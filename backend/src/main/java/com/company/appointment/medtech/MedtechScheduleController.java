package com.company.appointment.medtech;

import com.company.appointment.common.ApiResult;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 医技排班管理（工作台 / 模板 / 日历 / 号源 / 节假日 / 生成 / 停诊 / 复制上周）。
 *
 * <p>契约对齐 EHR {@code /api/v1/medtech-schedule/**}。排班是「查询时惰性生成 + 管理端显式干预」：
 * 查日历/号源时按模板补齐当天时段，干预（停诊、停时段、改容量、复制上周）直接落在号源行上。
 */
@RestController
@RequestMapping("/api/v1/medtech-schedule")
@CrossOrigin(origins = "*")
public class MedtechScheduleController {

    private static final List<Map<String, Object>> APPOINT_TYPES = List.of(
            Map.of("code", "TIMESLOT", "label", "时段（数量池）"),
            Map.of("code", "REALTIME", "label", "时长（占位池）"));
    private static final List<Map<String, Object>> APPOINT_MODES = List.of(
            Map.of("code", "APPLY", "label", "申请单"),
            Map.of("code", "ITEM", "label", "项目"),
            Map.of("code", "POSITION", "label", "部位"),
            Map.of("code", "METHOD", "label", "方法"));

    private final MedtechScheduleStore store;

    public MedtechScheduleController(MedtechScheduleStore store) {
        this.store = store;
    }

    // ------------------------------------------------------------------ 工作台

    @GetMapping("/workspace")
    public ApiResult<Map<String, Object>> workspace() {
        LocalDate today = LocalDate.now();
        List<Map<String, Object>> groups = new ArrayList<>();
        int enabled = 0;
        int todaySlots = 0;
        int closedDays = 0;
        for (MedtechScheduleStore.Group group : store.listGroups()) {
            store.ensureSchedule(group, today);
            List<MedtechScheduleStore.ClosedDay> closed = store.listClosedDays(group.groupCode);
            List<MedtechScheduleStore.Slot> slots = store.findSlots(group.groupCode, today);
            if (group.enabled) enabled++;
            todaySlots += slots.size();
            closedDays += closed.size();
            Map<String, Object> row = store.groupRow(group, today);
            row.put("todaySlots", slots.size());
            row.put("todayCapacity", slots.stream().mapToInt(slot -> slot.canNum).sum());
            row.put("todayBooked", slots.stream().mapToInt(slot -> slot.reservedNum).sum());
            row.put("closedDates", closed.stream().map(day -> day.closedDate).toList());
            groups.add(row);
        }
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("groups", groups.size());
        counts.put("enabled", enabled);
        counts.put("todaySlots", todaySlots);
        counts.put("closedDays", closedDays);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("counts", counts);
        result.put("groups", groups);
        result.put("today", MedtechScheduleStore.DATE_TEXT.format(today));
        result.put("appointTypes", APPOINT_TYPES);
        result.put("appointModes", APPOINT_MODES);
        return ApiResult.ok(result);
    }

    // ------------------------------------------------------------------ 模板

    @GetMapping("/groups/{groupCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> groupDetail(@PathVariable String groupCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        Map<String, Object> row = store.groupRow(group, LocalDate.now());
        row.put("items", group.items.stream().map(item -> Map.of(
                "itemCode", item.itemCode, "itemName", item.itemName, "seatNum", item.seatNum)).toList());
        row.put("closedDays", store.listClosedDays(groupCode).stream().map(day -> {
            Map<String, Object> closed = new LinkedHashMap<>();
            closed.put("date", day.closedDate);
            closed.put("reason", day.reason == null ? "" : day.reason);
            return closed;
        }).toList());
        return ResponseEntity.ok(ApiResult.ok(row));
    }

    @PostMapping("/groups")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveGroup(@RequestBody GroupRequest request) {
        if (request == null || request.groupCode() == null || request.groupCode().isBlank()) {
            return badRequest("服务组编码不能为空");
        }
        if (request.slotMinutes() <= 0) return badRequest("时段长度必须大于 0 分钟");
        if (request.appointDays() <= 0 || request.appointDays() > 90) return badRequest("可约天数必须在 1-90 天之间");

        List<MedtechScheduleStore.Period> periods = parsePeriods(request.periodDefs());
        LocalTime workStart;
        LocalTime workEnd;
        LocalTime restStart;
        LocalTime restEnd;
        if (periods.isEmpty()) {
            workStart = parseTime(request.workStart(), "上班时间");
            workEnd = parseTime(request.workEnd(), "下班时间");
            restStart = isBlank(request.restStart()) ? null : parseTime(request.restStart(), "午休开始");
            restEnd = isBlank(request.restEnd()) ? null : parseTime(request.restEnd(), "午休结束");
        } else {
            workStart = periods.get(0).start;
            workEnd = periods.get(periods.size() - 1).end;
            restStart = periods.size() >= 2 ? periods.get(0).end : null;
            restEnd = periods.size() >= 2 ? periods.get(1).start : null;
        }
        if (!workStart.isBefore(workEnd)) {
            return badRequest("上班时间必须早于下班时间（当日 00:00–23:59 内）；24 小时跨午夜排班暂不支持");
        }
        if (restStart != null && restEnd != null && !restStart.isBefore(restEnd)) {
            return badRequest("午休开始必须早于结束");
        }
        if (restStart != null && restEnd != null && (restStart.isBefore(workStart) || restEnd.isAfter(workEnd))) {
            return badRequest("午休时段必须落在上班时间内（" + workStart + "–" + workEnd + "）");
        }
        if (!List.of("TIMESLOT", "REALTIME").contains(request.appointType())) {
            return badRequest("号池类型只能是 TIMESLOT 或 REALTIME：" + request.appointType());
        }
        if (!List.of("APPLY", "ITEM", "POSITION", "METHOD").contains(request.appointMode())) {
            return badRequest("预约模式只能是 APPLY/ITEM/POSITION/METHOD：" + request.appointMode());
        }
        if ("TIMESLOT".equals(request.appointType()) && request.slotCapacity() <= 0) {
            return badRequest("数量池的每段容量必须大于 0");
        }

        MedtechScheduleStore.Group existing = store.findGroup(request.groupCode()).orElse(null);
        if (existing == null) {
            existing = new MedtechScheduleStore.Group(request.groupCode(), request.groupName(), request.execOrg());
        }
        existing.groupName = isBlank(request.groupName()) ? existing.groupCode : request.groupName().trim();
        existing.execOrg = request.execOrg() == null ? existing.execOrg : request.execOrg();
        if (request.execWorkgroupCode() != null) {
            existing.execWorkgroupCode = isBlank(request.execWorkgroupCode()) ? null : request.execWorkgroupCode().trim();
        }
        existing.appointType = request.appointType();
        existing.appointMode = request.appointMode();
        existing.seatNum = request.seatNum();
        existing.appointDays = request.appointDays();
        existing.delayAppointMinutes = Math.max(request.delayAppointMinutes(), 0);
        existing.slotMinutes = request.slotMinutes();
        existing.slotCapacity = Math.max(request.slotCapacity(), 0);
        existing.workStart = workStart;
        existing.workEnd = workEnd;
        existing.restStart = restStart;
        existing.restEnd = restEnd;
        existing.periods = new ArrayList<>(periods);
        existing.periodDefs = encodePeriods(periods);
        if (request.enabled() != null) existing.enabled = request.enabled();
        existing.autoEnabled = Boolean.TRUE.equals(request.autoEnabled());
        existing.autoSource = isBlank(request.autoSource()) ? "TEMPLATE" : request.autoSource().trim().toUpperCase();
        if (!List.of("TEMPLATE", "LAST_WEEK").contains(existing.autoSource)) {
            return badRequest("自动排班来源只能是 TEMPLATE 或 LAST_WEEK：" + request.autoSource());
        }
        existing.autoLeadDays = request.autoLeadDays() <= 0
                ? Math.max(request.appointDays(), 1)
                : Math.min(request.autoLeadDays(), 90);
        // 可约项目属于服务组主数据：不带 items 时保留原清单，避免整体替换把项目清空
        List<MedtechScheduleStore.GroupItem> itemsToSave = null;
        if (request.items() != null) {
            itemsToSave = request.items().stream()
                    .filter(item -> item != null && item.itemCode() != null && !item.itemCode().isBlank())
                    .map(item -> new MedtechScheduleStore.GroupItem(item.itemCode(),
                            isBlank(item.itemName()) ? item.itemCode() : item.itemName(), item.seatNum()))
                    .toList();
        }
        store.saveGroup(existing);
        if (itemsToSave != null) {
            store.replaceItems(existing.groupCode, itemsToSave);
        }
        MedtechScheduleStore.Group saved = store.requireGroup(existing.groupCode);
        return ResponseEntity.ok(ApiResult.ok(store.groupRow(saved, LocalDate.now())));
    }

    // ------------------------------------------------------------------ 日历 / 号源

    @GetMapping("/calendar")
    public ResponseEntity<ApiResult<Map<String, Object>>> calendar(
            @RequestParam String groupCode,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate start;
        LocalDate end;
        try {
            start = isBlank(from) ? LocalDate.now() : LocalDate.parse(from, MedtechScheduleStore.DATE_TEXT);
            end = isBlank(to) ? start.plusDays(Math.max(group.appointDays, 1) - 1L)
                    : LocalDate.parse(to, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + from);
        }
        if (end.isBefore(start)) return badRequest("结束日期不能早于开始日期");
        List<Map<String, Object>> days = new ArrayList<>();
        for (LocalDate cursor = start; !cursor.isAfter(end); cursor = cursor.plusDays(1)) {
            LocalDate date = cursor;
            store.ensureSchedule(group, date);
            List<MedtechScheduleStore.Slot> slots = store.findSlots(group.groupCode, date);
            MedtechScheduleStore.ClosedDay closed = store.listClosedDays(group.groupCode).stream()
                    .filter(day -> day.closedDate.equals(MedtechScheduleStore.DATE_TEXT.format(date)))
                    .findFirst().orElse(null);
            MedtechScheduleStore.Holiday holiday = store.holidayOf(group.groupCode, date).orElse(null);
            Map<String, Object> day = new LinkedHashMap<>();
            day.put("date", MedtechScheduleStore.DATE_TEXT.format(date));
            day.put("weekday", weekdayLabel(date));
            day.put("closed", closed != null);
            day.put("closedReason", closed == null ? null : closed.reason);
            day.put("holiday", holiday == null ? null : holiday.holiday);
            day.put("holidayReason", holiday == null ? null : holiday.reason);
            day.put("slotCount", slots.size());
            day.put("suspendedSlots", slots.stream().filter(slot -> !slot.isOpen()).count());
            day.put("capacity", slots.stream().mapToInt(slot -> slot.canNum).sum());
            day.put("reserved", slots.stream().mapToInt(slot -> slot.reservedNum).sum());
            day.put("occupied", slots.stream().filter(slot -> slot.reservedFlag).count());
            day.put("slots", slots.stream().map(slot -> store.slotRow(group, slot)).toList());
            days.add(day);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groupCode", group.groupCode);
        result.put("groupName", group.groupName);
        result.put("appointType", group.appointType);
        result.put("slotMinutes", group.slotMinutes);
        result.put("from", MedtechScheduleStore.DATE_TEXT.format(start));
        result.put("to", MedtechScheduleStore.DATE_TEXT.format(end));
        result.put("days", days);
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @GetMapping("/slots")
    public ResponseEntity<ApiResult<Map<String, Object>>> slots(@RequestParam String groupCode,
                                                                @RequestParam String date) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate day;
        try {
            day = LocalDate.parse(date, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + date);
        }
        store.ensureSchedule(group, day);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groupCode", group.groupCode);
        result.put("groupName", group.groupName);
        result.put("date", MedtechScheduleStore.DATE_TEXT.format(day));
        result.put("appointType", group.appointType);
        result.put("slotMinutes", group.slotMinutes);
        result.put("rows", store.findSlots(group.groupCode, day).stream()
                .map(slot -> store.slotRow(group, slot)).toList());
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 生成 / 自动排班

    public record GenerateRequest(String groupCode, Integer days, String source, String from) {}

    @PostMapping("/generate")
    public ResponseEntity<ApiResult<Map<String, Object>>> generate(@RequestBody GenerateRequest request) {
        MedtechScheduleStore.Group group = store.findGroup(request.groupCode()).orElse(null);
        if (group == null) return notFound(request.groupCode());
        String source = isBlank(request.source()) ? "TEMPLATE" : request.source().trim().toUpperCase();
        if (!List.of("TEMPLATE", "LAST_WEEK").contains(source)) {
            return badRequest("排班来源只能是 TEMPLATE 或 LAST_WEEK：" + request.source());
        }
        int window = request.days() == null || request.days() <= 0
                ? Math.max(group.appointDays, 1) : Math.min(request.days(), 90);
        LocalDate start;
        try {
            start = isBlank(request.from()) ? LocalDate.now()
                    : LocalDate.parse(request.from(), MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + request.from());
        }
        int created = 0;
        int copied = 0;
        int fallback = 0;
        int skipped = 0;
        List<Map<String, Object>> holidayHints = new ArrayList<>();
        for (int offset = 0; offset < window; offset++) {
            LocalDate date = start.plusDays(offset);
            MedtechScheduleStore.Holiday holiday = store.holidayOf(group.groupCode, date).orElse(null);
            if (holiday != null && "HOLIDAY".equals(holiday.holiday)) {
                skipped++;
                Map<String, Object> hint = new LinkedHashMap<>();
                hint.put("date", MedtechScheduleStore.DATE_TEXT.format(date));
                hint.put("weekday", weekdayLabel(date));
                hint.put("holiday", holiday.holiday);
                hint.put("note", "节假日停诊，未生成排班");
                holidayHints.add(hint);
                continue;
            }
            if (store.isClosed(group.groupCode, date) || store.hasSchedule(group.groupCode, date)) {
                skipped++;
                continue;
            }
            if ("LAST_WEEK".equals(source)) {
                if (store.copyLastWeekSlots(group, date) > 0) {
                    copied++;
                    continue;
                }
                fallback++;
            }
            store.ensureSchedule(group, date);
            created++;
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groupCode", group.groupCode);
        result.put("source", source);
        result.put("from", MedtechScheduleStore.DATE_TEXT.format(start));
        result.put("window", window);
        result.put("createdDays", created);
        result.put("copiedDays", copied);
        result.put("fallbackDays", fallback);
        result.put("skippedDays", skipped);
        result.put("holidayHints", holidayHints);
        result.put("warnings", store.holidaySuggestions(group.groupCode, start, start.plusDays(window - 1L)));
        result.put("reply", "LAST_WEEK".equals(source)
                ? "已按上周同期复制 " + copied + " 天排班（上周无排班的 " + fallback + " 天按模板补齐），跳过 "
                        + skipped + " 天（已排班或停诊）。"
                : "已生成 " + created + " 天排班，跳过 " + skipped + " 天（已排班或停诊）。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @PostMapping("/auto/run")
    public ApiResult<Map<String, Object>> runAuto() {
        LocalDate today = LocalDate.now();
        List<Map<String, Object>> groups = new ArrayList<>();
        int totalCreated = 0;
        for (MedtechScheduleStore.Group group : store.listGroups()) {
            if (!group.autoEnabled) continue;
            int days = Math.max(group.autoLeadDays, 1);
            LocalDate until = today.plusDays(days - 1L);
            int created = 0;
            int skipped = 0;
            for (LocalDate date = today; !date.isAfter(until); date = date.plusDays(1)) {
                MedtechScheduleStore.Holiday holiday = store.holidayOf(group.groupCode, date).orElse(null);
                if (holiday != null && "HOLIDAY".equals(holiday.holiday)) {
                    skipped++;
                    continue;
                }
                if (store.isClosed(group.groupCode, date) || store.hasSchedule(group.groupCode, date)) {
                    skipped++;
                    continue;
                }
                store.ensureSchedule(group, date);
                created++;
            }
            totalCreated += created;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("groupCode", group.groupCode);
            row.put("groupName", group.groupName);
            row.put("autoSource", group.autoSource);
            row.put("autoLeadDays", group.autoLeadDays);
            row.put("createdDays", created);
            row.put("skippedDays", skipped);
            groups.add(row);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groups", groups);
        result.put("createdDays", totalCreated);
        result.put("reply", groups.isEmpty() ? "没有开启自动排班的服务组。"
                : "已按自动规则补齐 " + groups.size() + " 个服务组、共 " + totalCreated + " 天排班。");
        return ApiResult.ok(result);
    }

    // ------------------------------------------------------------------ 停诊 / 恢复 / 复制

    public record CloseRequest(String reason) {}

    @PostMapping("/days/{groupCode}/{date}/close")
    public ResponseEntity<ApiResult<Map<String, Object>>> closeDay(@PathVariable String groupCode,
                                                                   @PathVariable String date,
                                                                   @RequestBody(required = false) CloseRequest request) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate day;
        try {
            day = LocalDate.parse(date, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + date);
        }
        Map<String, Object> closed = store.closeDayAndSuspend(groupCode, day, request == null ? null : request.reason());
        int suspended = (Integer) closed.get("suspendedSlots");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("date", MedtechScheduleStore.DATE_TEXT.format(day));
        result.put("suspendedSlots", suspended);
        result.put("reply", MedtechScheduleStore.DATE_TEXT.format(day) + " 已停诊"
                + (request == null || isBlank(request.reason()) ? "。" : "（" + request.reason() + "）。")
                + (suspended > 0 ? "仍有 " + suspended + " 个已占用的时段被置为停用，请另行联系患者改约。" : ""));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @PostMapping("/days/{groupCode}/{date}/reopen")
    public ResponseEntity<ApiResult<Map<String, Object>>> reopenDay(@PathVariable String groupCode,
                                                                    @PathVariable String date) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate day;
        try {
            day = LocalDate.parse(date, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + date);
        }
        store.reopenDay(groupCode, day);
        store.removeHoliday(groupCode, day);
        store.ensureSchedule(group, day);
        int slots = store.findSlots(groupCode, day).size();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("date", MedtechScheduleStore.DATE_TEXT.format(day));
        result.put("slotCount", slots);
        result.put("reply", MedtechScheduleStore.DATE_TEXT.format(day) + " 已恢复出诊，当前 " + slots + " 个时段。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @PostMapping("/days/{groupCode}/{date}/copy-last-week")
    public ResponseEntity<ApiResult<Map<String, Object>>> copyLastWeek(@PathVariable String groupCode,
                                                                       @PathVariable String date) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate target;
        try {
            target = LocalDate.parse(date, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + date);
        }
        LocalDate source = target.minusWeeks(1);
        List<MedtechScheduleStore.Slot> sourceSlots = store.findSlots(groupCode, source);
        if (sourceSlots.isEmpty()) {
            return ResponseEntity.status(409).body(ApiResult.fail("CONFLICT",
                    "上周同日（" + MedtechScheduleStore.DATE_TEXT.format(source) + "）没有排班，无法复制。"));
        }
        if (store.isClosed(groupCode, target)) {
            return ResponseEntity.status(409).body(ApiResult.fail("CONFLICT",
                    MedtechScheduleStore.DATE_TEXT.format(target) + " 是停诊日，请先恢复出诊再复制。"));
        }
        if (store.hasSchedule(groupCode, target)) {
            return ResponseEntity.status(409).body(ApiResult.fail("CONFLICT",
                    MedtechScheduleStore.DATE_TEXT.format(target) + " 已有排班，如需重排请先停诊再恢复。"));
        }
        int count = store.copyLastWeekSlots(group, target);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("date", MedtechScheduleStore.DATE_TEXT.format(target));
        result.put("sourceDate", MedtechScheduleStore.DATE_TEXT.format(source));
        result.put("slotCount", count);
        result.put("reply", "已按 " + MedtechScheduleStore.DATE_TEXT.format(source) + " 复制 " + count
                + " 个时段到 " + MedtechScheduleStore.DATE_TEXT.format(target) + "。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 单段干预

    public record SlotStatusRequest(String status) {}

    @PostMapping("/slots/{slotCode}/status")
    public ResponseEntity<ApiResult<Map<String, Object>>> updateSlotStatus(@PathVariable String slotCode,
                                                                           @RequestBody SlotStatusRequest request) {
        if (store.findSlot(slotCode).isEmpty()) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "号源时段不存在：" + slotCode));
        }
        String target = "SUSPENDED".equalsIgnoreCase(request == null ? null : request.status())
                ? "SUSPENDED" : "OPEN";
        store.updateSlotStatus(slotCode, target);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("slotCode", slotCode);
        result.put("slotStatus", target);
        result.put("reply", slotCode + ("OPEN".equals(target) ? " 已恢复可约。" : " 已停用。"));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    public record SlotCapacityRequest(Integer canNum) {}

    @PostMapping("/slots/{slotCode}/capacity")
    public ResponseEntity<ApiResult<Map<String, Object>>> updateSlotCapacity(
            @PathVariable String slotCode, @RequestBody SlotCapacityRequest request) {
        MedtechScheduleStore.Slot slot = store.findSlot(slotCode).orElse(null);
        if (slot == null) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "号源时段不存在：" + slotCode));
        }
        int canNum = request == null || request.canNum() == null ? 0 : request.canNum();
        if (canNum < 0) return badRequest("可约数不能为负数");
        if (canNum < slot.reservedNum) {
            return ResponseEntity.status(409).body(ApiResult.fail("CONFLICT",
                    "可约数不能小于已约数（当前已约 " + slot.reservedNum + "）。"));
        }
        store.updateSlotCapacity(slotCode, canNum);
        MedtechScheduleStore.Slot updated = store.requireSlot(slotCode);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("slotCode", slotCode);
        result.put("canNum", updated.canNum);
        result.put("reservedNum", updated.reservedNum);
        result.put("reply", slotCode + " 可约数已改为 " + updated.canNum + "。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 节假日

    @GetMapping("/holidays")
    public ResponseEntity<ApiResult<Map<String, Object>>> holidays(@RequestParam String groupCode,
                                                                   @RequestParam(required = false) String from,
                                                                   @RequestParam(required = false) String to) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate start;
        LocalDate end;
        try {
            start = isBlank(from) ? LocalDate.now() : LocalDate.parse(from, MedtechScheduleStore.DATE_TEXT);
            end = isBlank(to) ? start.plusDays(Math.max(group.appointDays, 1) - 1L)
                    : LocalDate.parse(to, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + from);
        }
        if (end.isBefore(start)) return badRequest("结束日期不能早于开始日期");
        List<Map<String, Object>> rows = new ArrayList<>();
        for (MedtechScheduleStore.Holiday holiday : store.listHolidays(groupCode)) {
            LocalDate day = LocalDate.parse(holiday.date);
            if (day.isBefore(start) || day.isAfter(end)) continue;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("date", holiday.date);
            row.put("weekday", weekdayLabel(day));
            row.put("holiday", holiday.holiday);
            row.put("reason", holiday.reason);
            rows.add(row);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groupCode", group.groupCode);
        result.put("groupName", group.groupName);
        result.put("from", MedtechScheduleStore.DATE_TEXT.format(start));
        result.put("to", MedtechScheduleStore.DATE_TEXT.format(end));
        result.put("rows", rows);
        result.put("warnings", store.holidaySuggestions(groupCode, start, end));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    public record HolidayRequest(String groupCode, String date, String holiday, String reason) {}

    @PostMapping("/holidays")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveHoliday(@RequestBody HolidayRequest request) {
        MedtechScheduleStore.Group group = request == null || request.groupCode() == null
                ? null : store.findGroup(request.groupCode()).orElse(null);
        if (group == null) return notFound(request == null ? null : request.groupCode());
        LocalDate day;
        try {
            day = LocalDate.parse(request.date(), MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException | NullPointerException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + (request == null ? null : request.date()));
        }
        String type = isBlank(request.holiday()) ? "HOLIDAY" : request.holiday().trim().toUpperCase();
        if (!List.of("HOLIDAY", "MAKEUP_WORK").contains(type)) {
            return badRequest("节假日类型只能是 HOLIDAY（法定节假日）或 MAKEUP_WORK（串休上班）：" + request.holiday());
        }
        String reason = isBlank(request.reason())
                ? ("HOLIDAY".equals(type) ? "法定节假日" : "串休调休上班")
                : request.reason().trim();
        store.saveHoliday(group.groupCode, day, type, reason);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groupCode", group.groupCode);
        result.put("date", MedtechScheduleStore.DATE_TEXT.format(day));
        result.put("holiday", type);
        if ("MAKEUP_WORK".equals(type)) {
            store.reopenDay(group.groupCode, day);
            store.ensureSchedule(group, day);
            int slots = store.findSlots(group.groupCode, day).size();
            result.put("slotCount", slots);
            result.put("reply", MedtechScheduleStore.DATE_TEXT.format(day) + " 已登记为串休调休上班日，自动补齐后当前 "
                    + slots + " 个时段。");
        } else {
            store.closeDayAndSuspend(group.groupCode, day, reason);
            result.put("reply", MedtechScheduleStore.DATE_TEXT.format(day) + " 已登记为法定节假日（停诊），当日时段已撤。");
        }
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @DeleteMapping("/holidays")
    public ResponseEntity<ApiResult<Map<String, Object>>> removeHoliday(@RequestParam String groupCode,
                                                                        @RequestParam String date) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        LocalDate day;
        try {
            day = LocalDate.parse(date, MedtechScheduleStore.DATE_TEXT);
        } catch (DateTimeParseException e) {
            return badRequest("日期格式应为 yyyy-MM-dd：" + date);
        }
        boolean had = store.holidayOf(groupCode, day).isPresent();
        store.removeHoliday(groupCode, day);
        if (had) {
            store.reopenDay(groupCode, day);
            store.ensureSchedule(group, day);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groupCode", group.groupCode);
        result.put("date", MedtechScheduleStore.DATE_TEXT.format(day));
        result.put("removed", had);
        if (had) {
            int slots = store.findSlots(groupCode, day).size();
            result.put("slotCount", slots);
            result.put("reply", MedtechScheduleStore.DATE_TEXT.format(day) + " 已取消节假日/串休登记，自动补齐后当前 "
                    + slots + " 个时段。");
        } else {
            result.put("reply", MedtechScheduleStore.DATE_TEXT.format(day) + " 本来就没有节假日登记。");
        }
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 辅助

    /** 服务组模板写入参数（含 V233 出诊时段）。 */
    public record GroupRequest(String groupCode, String groupName, String execOrg, String execWorkgroupCode,
                               String appointType, String appointMode, int seatNum, int appointDays,
                               int delayAppointMinutes, int slotMinutes, int slotCapacity,
                               String workStart, String workEnd, String restStart, String restEnd,
                               String periodDefs, Boolean enabled, Boolean autoEnabled, String autoSource,
                               int autoLeadDays, List<ItemRequest> items) {}

    public record ItemRequest(String itemCode, String itemName, int seatNum) {}

    private static List<MedtechScheduleStore.Period> parsePeriods(String defs) {
        List<MedtechScheduleStore.Period> periods = new ArrayList<>();
        if (isBlank(defs)) return periods;
        for (String chunk : defs.split(";")) {
            String item = chunk.trim();
            if (item.isEmpty()) continue;
            String name = "";
            String window = item;
            int bar = item.indexOf('|');
            if (bar >= 0) {
                name = item.substring(0, bar).trim();
                window = item.substring(bar + 1).trim();
            }
            int dash = window.indexOf('-');
            if (dash <= 0 || dash == window.length() - 1) {
                throw new IllegalArgumentException("出诊时段格式应为 名称|HH:mm-HH:mm：" + item);
            }
            try {
                periods.add(new MedtechScheduleStore.Period(name,
                        LocalTime.parse(window.substring(0, dash).trim()),
                        LocalTime.parse(window.substring(dash + 1).trim())));
            } catch (DateTimeParseException e) {
                throw new IllegalArgumentException("出诊时段时间格式应为 HH:mm：" + window);
            }
        }
        LocalTime previousEnd = null;
        for (MedtechScheduleStore.Period period : periods) {
            if (previousEnd != null && !previousEnd.isBefore(period.start)) {
                throw new IllegalArgumentException("出诊时段需按时间先后排列且不能重叠，请检查 " + period.getWindow());
            }
            previousEnd = period.end;
        }
        return periods;
    }

    private static String encodePeriods(List<MedtechScheduleStore.Period> periods) {
        if (periods == null || periods.isEmpty()) return null;
        StringBuilder text = new StringBuilder();
        for (MedtechScheduleStore.Period period : periods) {
            if (text.length() > 0) text.append(';');
            if (period.name != null && !period.name.isBlank()) {
                text.append(period.name.replace("|", "").replace(";", "").trim()).append('|');
            }
            text.append(period.getWindow());
        }
        return text.toString();
    }

    private static LocalTime parseTime(String text, String label) {
        if (isBlank(text)) throw new IllegalArgumentException(label + "不能为空");
        try {
            return LocalTime.parse(text.trim());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(label + "格式应为 HH:mm：" + text);
        }
    }

    private static String weekdayLabel(LocalDate date) {
        return new String[]{"周一", "周二", "周三", "周四", "周五", "周六", "周日"}
                [date.getDayOfWeek().getValue() - 1];
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static ResponseEntity<ApiResult<Map<String, Object>>> notFound(String groupCode) {
        return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "服务组不存在：" + groupCode));
    }

    private static ResponseEntity<ApiResult<Map<String, Object>>> badRequest(String message) {
        return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", message));
    }

    /** 供测试引用（节假日相邻判断口径）。 */
    static boolean adjacent(long days) {
        return Math.abs(days) <= 7;
    }

    static long daysBetween(LocalDate left, LocalDate right) {
        return ChronoUnit.DAYS.between(left, right);
    }

    static boolean isWeekend(LocalDate date) {
        return date.getDayOfWeek() == DayOfWeek.SATURDAY || date.getDayOfWeek() == DayOfWeek.SUNDAY;
    }
}
