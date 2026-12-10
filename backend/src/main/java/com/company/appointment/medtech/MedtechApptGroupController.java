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

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 预约服务组维护（左栏分组列表 + 右栏 4 个 Tab：预约控制 / 注意事项 / 检查项目 / 登记人员）。
 *
 * <p>契约对齐 EHR {@code /api/v1/medtech-appt-groups/**}，保留其关键业务校验：
 * 设备类型必填、同设备类型占位内容必须一致（FR-6）、同执行工作组排班口径必须一致、
 * APPLY 组不维护检查项目（FR-7）、APPLY 组匹配规则强制 pass/0。
 */
@RestController
@RequestMapping("/api/v1/medtech-appt-groups")
@CrossOrigin(origins = "*")
public class MedtechApptGroupController {

    private static final List<String> MODES = List.of("APPLY", "ITEM", "POSITION", "METHOD");
    private static final List<String> TYPES = List.of("TIMESLOT", "REALTIME");

    private final MedtechScheduleStore store;

    public MedtechApptGroupController(MedtechScheduleStore store) {
        this.store = store;
    }

    // ------------------------------------------------------------------ 列表 / 详情

    @GetMapping
    public ApiResult<Map<String, Object>> list() {
        return ApiResult.ok(Map.of("rows", store.listGroups().stream().map(store::groupRow).toList()));
    }

    @GetMapping("/exec-workgroups")
    public ApiResult<Map<String, Object>> execWorkgroups() {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (MedtechScheduleStore.ExecWorkgroup workgroup : store.listExecWorkgroups()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("workgroupCode", workgroup.workgroupCode);
            row.put("workgroupName", workgroup.workgroupName);
            row.put("sourceDeptCode", workgroup.sourceDeptCode);
            row.put("sourceDeptName", workgroup.sourceDeptName);
            rows.add(row);
        }
        return ApiResult.ok(Map.of("rows", rows));
    }

    @GetMapping("/staff-directory")
    public ApiResult<Map<String, Object>> staffDirectory() {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (MedtechScheduleStore.StaffDirectoryRow staff : store.staffDirectory()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("staffCode", staff.staffCode);
            row.put("displayName", staff.displayName);
            rows.add(row);
        }
        return ApiResult.ok(Map.of("rows", rows));
    }

    @GetMapping("/{groupCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> detail(@PathVariable String groupCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("group", withCounts(group));
        result.put("notices", noticeRows(group));
        result.put("items", itemRows(group));
        result.put("staff", staffRows(group));
        result.put("deptScopes", deptScopes(group));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 预约控制保存

    @PostMapping("/{groupCode}/maintenance")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveMaintenance(
            @PathVariable String groupCode, @RequestBody Map<String, Object> fields) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);

        String deviceType = text(fields.get("deviceType"));
        if (deviceType.isEmpty()) {
            return badRequest("设备类型为必填项");
        }
        String matchRule = text(fields.get("matchRule"));
        if (matchRule.isEmpty()) matchRule = "pass";
        if (!List.of("pass", "veto").contains(matchRule)) {
            return badRequest("匹配规则只能是 pass（一票通过）或 veto（一票否决）");
        }
        int priority = intOf(fields.get("matchPriority"));
        if (priority < 0 || priority > 999) {
            return badRequest("匹配优先级须在 0-999 之间");
        }
        String appointMode = text(fields.get("appointMode"));
        if (!appointMode.isEmpty() && !MODES.contains(appointMode)) {
            return badRequest("占位内容只能是 APPLY/ITEM/POSITION/METHOD：" + appointMode);
        }
        String appointType = text(fields.get("appointType"));
        if (!appointType.isEmpty() && !TYPES.contains(appointType)) {
            return badRequest("占位方式只能是 TIMESLOT/REALTIME：" + appointType);
        }
        for (String key : List.of("opdBookableDays", "ipdBookableDays", "chkBookableDays")) {
            int days = intOf(fields.get(key));
            if (days < 1 || days > 90) {
                return badRequest("可预约天数必须在 1-90 天之间（" + key + "）");
            }
        }
        for (String key : List.of("opdDelayMinutes", "ipdDelayMinutes", "chkDelayMinutes",
                "opdReleaseMinutes", "ipdReleaseMinutes", "chkReleaseMinutes")) {
            int minutes = intOf(fields.get(key));
            if (minutes < 0 || minutes > 10080) {
                return badRequest("延时分钟须在 0-10080 之间（" + key + "）");
            }
        }

        String effectiveMode = appointMode.isEmpty() ? group.appointMode : appointMode;
        // APPLY（整单占号）不按项目/部位/方法匹配，匹配规则重置为 pass/0（PRD FR-7）
        if ("APPLY".equals(effectiveMode)) {
            matchRule = "pass";
            priority = 0;
        }
        // 同设备类型占位内容必须一致（PRD FR-6）
        List<MedtechScheduleStore.Group> conflicts = store.conflictingAppointModeGroups(groupCode, deviceType, effectiveMode);
        if (!conflicts.isEmpty()) {
            MedtechScheduleStore.Group first = conflicts.get(0);
            return badRequest("占位内容必须一致：设备类型 " + deviceType + " 下已有「" + first.groupName
                    + "」（" + first.groupCode + "）使用 " + modeLabel(first.appointMode)
                    + "，本组不能改为 " + modeLabel(effectiveMode) + "（同设备类型下申请单占号口径必须唯一）");
        }
        // 同执行工作组排班口径必须一致（2026-12-04 用户口径）
        String effectiveType = appointType.isEmpty() ? group.appointType : appointType;
        List<Map<String, Object>> scheduleConflicts =
                store.conflictingScheduleGroups(groupCode, group.execWorkgroupCode, effectiveType, effectiveMode);
        if (!scheduleConflicts.isEmpty()) {
            Map<String, Object> first = scheduleConflicts.get(0);
            return badRequest("排班口径必须一致：执行工作组下已有「" + first.get("groupName")
                    + "」（" + first.get("groupCode") + "）的" + first.get("difference")
                    + "与本组不同，请保持一致或把本组挂到其它执行工作组");
        }

        // ---- 写入维护面（feed 到 Group 后由 Store 落库） ----
        group.deviceType = deviceType;
        group.address = text(fields.get("address"));
        group.matchRule = matchRule;
        group.matchPriority = priority;
        group.appointMode = effectiveMode;
        group.appointType = effectiveType;
        if (fields.get("execWorkgroupCode") != null) {
            String workgroup = text(fields.get("execWorkgroupCode"));
            group.execWorkgroupCode = workgroup.isEmpty() ? null : workgroup;
        }
        if (fields.get("enabled") instanceof Boolean enabled) {
            group.enabled = enabled;
        }
        applyChannel(group.opd, fields, "opd");
        applyChannel(group.ipd, fields, "ipd");
        applyChannel(group.chk, fields, "chk");

        Object scopes = fields.get("deptScopes");
        Map<String, MedtechScheduleStore.DeptScope> scopesToSave = new LinkedHashMap<>();
        if (scopes instanceof Map<?, ?> scopeMap) {
            for (String channel : List.of("opd", "ipd")) {
                Object raw = scopeMap.get(channel);
                if (raw == null) raw = scopeMap.get(channel.toUpperCase(Locale.ROOT));
                if (!(raw instanceof Map<?, ?> scope)) continue;
                String mode = text(scope.get("mode"));
                String normalizedMode = mode.isEmpty() ? "WHITELIST" : mode.toUpperCase(Locale.ROOT);
                if (!List.of("WHITELIST", "BLACKLIST").contains(normalizedMode)) {
                    return badRequest("科室范围模式只能是 WHITELIST（白名单）或 BLACKLIST（黑名单）");
                }
                List<String> codes = codesOf(scope.get("deptCodes"));
                String key = channel.toUpperCase(Locale.ROOT);
                MedtechScheduleStore.DeptScope deptScope = new MedtechScheduleStore.DeptScope(key);
                deptScope.mode = normalizedMode;
                deptScope.deptCodes = new ArrayList<>(codes);
                scopesToSave.put(key, deptScope);
            }
        }

        store.saveGroup(group);
        scopesToSave.forEach((channel, scope) ->
                store.replaceDeptScope(groupCode, channel, scope.mode, scope.deptCodes));
        // 重新读回，保证返回的是落库后的状态
        group = store.requireGroup(groupCode);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("group", withCounts(group));
        result.put("deptScopes", deptScopes(group));
        result.put("reply", "服务组维护信息已保存。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 卡片级启停

    @PostMapping("/{groupCode}/enabled")
    public ResponseEntity<ApiResult<Map<String, Object>>> setEnabled(@PathVariable String groupCode,
                                                                    @RequestBody Map<String, Object> body) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        boolean enabled = body.get("enabled") instanceof Boolean value && value;
        group.enabled = enabled;
        store.saveGroup(group);
        group = store.requireGroup(groupCode);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("group", withCounts(group));
        result.put("reply", enabled ? "服务组已启用。" : "服务组已停用。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 注意事项

    @GetMapping("/{groupCode}/notices")
    public ResponseEntity<ApiResult<Map<String, Object>>> notices(@PathVariable String groupCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        return ResponseEntity.ok(ApiResult.ok(Map.of("rows", noticeRows(group))));
    }

    @PostMapping("/{groupCode}/notices")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveNotice(@PathVariable String groupCode,
                                                                     @RequestBody Map<String, Object> body) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        String code = text(body.get("noticeCode"));
        String content = text(body.get("noticeContent"));
        if (code.isEmpty()) return badRequest("注意事项编码不能为空");
        if (code.length() > 32) return badRequest("注意事项编码最长 32 字符");
        if (content.isEmpty()) return badRequest("注意事项内容不能为空");
        if (content.length() > 256) return badRequest("注意事项内容最长 256 字符");
        boolean enabled = !(body.get("enabled") instanceof Boolean value) || value;
        MedtechScheduleStore.Notice existing = group.notices.stream()
                .filter(item -> item.noticeCode.equals(code)).findFirst().orElse(null);
        boolean effectiveEnabled = body.get("enabled") instanceof Boolean value
                ? value : (existing == null || existing.enabled);
        MedtechScheduleStore.Notice saved = new MedtechScheduleStore.Notice(code, content, effectiveEnabled);
        store.saveNotice(groupCode, saved);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("notice", noticeRow(saved));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @DeleteMapping("/{groupCode}/notices/{noticeCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> deleteNotice(@PathVariable String groupCode,
                                                                       @PathVariable String noticeCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        if (!store.deleteNotice(groupCode, noticeCode)) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "注意事项不存在：" + noticeCode));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("removed", true);
        result.put("reply", "已删除注意事项 " + noticeCode + "。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 检查项目

    @GetMapping("/{groupCode}/items")
    public ResponseEntity<ApiResult<Map<String, Object>>> items(@PathVariable String groupCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        return ResponseEntity.ok(ApiResult.ok(Map.of("rows", itemRows(group))));
    }

    @PostMapping("/{groupCode}/items")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveItem(@PathVariable String groupCode,
                                                                   @RequestBody Map<String, Object> body) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        if ("APPLY".equals(group.appointMode)) {
            return badRequest("占位内容为申请单（整单占号）的服务组不维护检查项目；请先把占位内容改为「项目」");
        }
        String code = text(body.get("itemCode"));
        String name = text(body.get("itemName"));
        String positionCode = text(body.get("positionCode"));
        String positionName = text(body.get("positionName"));
        String methodCode = text(body.get("methodCode"));
        String methodName = text(body.get("methodName"));
        int seatNum = body.get("seatNum") == null ? 1 : intOf(body.get("seatNum"));
        if (code.isEmpty()) return badRequest("检查项目编码不能为空");
        if (code.length() > 32) return badRequest("检查项目编码最长 32 字符");
        if (name.isEmpty()) return badRequest("检查项目名称不能为空");
        if (name.length() > 120) return badRequest("检查项目名称最长 120 字符");
        if (seatNum < 1 || seatNum > 99) return badRequest("占位数量须在 1-99 之间");
        MedtechScheduleStore.GroupItem saved = new MedtechScheduleStore.GroupItem(
                code, name, positionCode, positionName, methodCode, methodName, seatNum);
        store.saveItem(groupCode, saved);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("item", itemRow(saved));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    @DeleteMapping("/{groupCode}/items/{itemCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> deleteItem(@PathVariable String groupCode,
                                                                     @PathVariable String itemCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        if ("APPLY".equals(group.appointMode)) {
            return badRequest("占位内容为申请单（整单占号）的服务组不维护检查项目；请先把占位内容改为「项目」");
        }
        if (!store.deleteItem(groupCode, itemCode)) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "检查项目不存在：" + itemCode));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("removed", true);
        result.put("reply", "已移除检查项目 " + itemCode + "。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 登记人员

    @GetMapping("/{groupCode}/staff")
    public ResponseEntity<ApiResult<Map<String, Object>>> staff(@PathVariable String groupCode) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        return ResponseEntity.ok(ApiResult.ok(Map.of("rows", staffRows(group))));
    }

    @PostMapping("/{groupCode}/staff")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveStaff(@PathVariable String groupCode,
                                                                    @RequestBody Map<String, Object> body) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        List<String> codes = codesOf(body.get("staffCodes"));
        store.replaceStaff(groupCode, codes);
        MedtechScheduleStore.Group refreshed = store.requireGroup(groupCode);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rows", staffRows(refreshed));
        result.put("reply", "登记人员名单已保存。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 科室范围

    @GetMapping("/{groupCode}/dept-scopes")
    public ResponseEntity<ApiResult<Map<String, Object>>> deptScope(@PathVariable String groupCode,
                                                                    @RequestParam String channel) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        String normalized = channel == null ? "" : channel.trim().toUpperCase(Locale.ROOT);
        if (!List.of("OPD", "IPD").contains(normalized)) {
            return badRequest("科室范围渠道只能是 OPD（门诊）或 IPD（住院）");
        }
        return ResponseEntity.ok(ApiResult.ok(singleScope(group, normalized)));
    }

    @PostMapping("/{groupCode}/dept-scopes")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveDeptScope(@PathVariable String groupCode,
                                                                        @RequestBody Map<String, Object> body) {
        MedtechScheduleStore.Group group = store.findGroup(groupCode).orElse(null);
        if (group == null) return notFound(groupCode);
        String channel = text(body.get("channel")).toUpperCase(Locale.ROOT);
        if (!List.of("OPD", "IPD").contains(channel)) {
            return badRequest("科室范围渠道只能是 OPD（门诊）或 IPD（住院）");
        }
        String mode = text(body.get("mode")).toUpperCase(Locale.ROOT);
        if (!List.of("WHITELIST", "BLACKLIST").contains(mode)) {
            return badRequest("科室范围模式只能是 WHITELIST（白名单）或 BLACKLIST（黑名单）");
        }
        store.replaceDeptScope(groupCode, channel, mode, new ArrayList<>(codesOf(body.get("deptCodes"))));
        Map<String, Object> result = singleScope(store.requireGroup(groupCode), channel);
        result.put("reply", channel + " 科室范围已保存。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    // ------------------------------------------------------------------ 辅助

    private static Map<String, Object> singleScope(MedtechScheduleStore.Group group, String channel) {
        MedtechScheduleStore.DeptScope scope = group.deptScopes.get(channel);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("channel", channel);
        result.put("mode", scope == null ? "WHITELIST" : scope.mode);
        result.put("deptCodes", scope == null ? List.of() : new ArrayList<>(scope.deptCodes));
        return result;
    }

    private static Map<String, Object> deptScopes(MedtechScheduleStore.Group group) {
        Map<String, Object> scopes = new LinkedHashMap<>();
        scopes.put("opd", singleScope(group, "OPD"));
        scopes.put("ipd", singleScope(group, "IPD"));
        return scopes;
    }

    /** 列表/详情共用的组行（带项目/注意/人员角标）。 */
    private Map<String, Object> withCounts(MedtechScheduleStore.Group group) {
        return store.groupRow(group, LocalDate.now());
    }

    private static List<Map<String, Object>> noticeRows(MedtechScheduleStore.Group group) {
        return group.notices.stream().map(MedtechApptGroupController::noticeRow).toList();
    }

    private static Map<String, Object> noticeRow(MedtechScheduleStore.Notice notice) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("groupCode", "");
        row.put("noticeCode", notice.noticeCode);
        row.put("noticeContent", notice.noticeContent);
        row.put("enabled", notice.enabled);
        return row;
    }

    private static List<Map<String, Object>> itemRows(MedtechScheduleStore.Group group) {
        return group.items.stream().map(MedtechApptGroupController::itemRow).toList();
    }

    private static Map<String, Object> itemRow(MedtechScheduleStore.GroupItem item) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("groupCode", "");
        row.put("itemCode", item.itemCode);
        row.put("itemName", item.itemName);
        row.put("positionCode", item.positionCode);
        row.put("positionName", item.positionName);
        row.put("methodCode", item.methodCode);
        row.put("methodName", item.methodName);
        row.put("seatNum", item.seatNum);
        row.put("enabled", item.enabled);
        return row;
    }

    private static List<Map<String, Object>> staffRows(MedtechScheduleStore.Group group) {
        return group.staff.stream().map(staff -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("groupCode", "");
            row.put("staffCode", staff.staffCode);
            row.put("displayName", staff.displayName);
            return row;
        }).toList();
    }

    private static void applyChannel(MedtechScheduleStore.ChannelControl channel, Map<String, Object> fields,
                                     String prefix) {
        String key = prefix + "Bookable";
        if (fields.get(key) instanceof Boolean value) channel.bookable = value;
        String centerKey = prefix + "CenterBookable";
        if (fields.get(centerKey) instanceof Boolean value) channel.centerBookable = value;
        // 住院渠道后端字段是 ipdClinicalBookable；体检渠道无 doctor 项
        String doctorKey = "ipd".equals(prefix) ? "ipdClinicalBookable" : prefix + "DoctorBookable";
        if (fields.get(doctorKey) instanceof Boolean value) channel.doctorBookable = value;
        String selfKey = prefix + "SelfBookable";
        if (fields.get(selfKey) instanceof Boolean value) channel.selfBookable = value;
        String daysKey = prefix + "BookableDays";
        if (fields.get(daysKey) != null) channel.bookableDays = intOf(fields.get(daysKey));
        String delayKey = prefix + "DelayMinutes";
        if (fields.get(delayKey) != null) channel.delayMinutes = intOf(fields.get(delayKey));
        String releaseKey = prefix + "ReleaseMinutes";
        if (fields.get(releaseKey) != null) channel.releaseMinutes = intOf(fields.get(releaseKey));
    }

    private static ResponseEntity<ApiResult<Map<String, Object>>> notFound(String groupCode) {
        return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "服务组不存在：" + groupCode));
    }

    private static ResponseEntity<ApiResult<Map<String, Object>>> badRequest(String message) {
        return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", message));
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static int intOf(Object value) {
        if (value instanceof Number number) return number.intValue();
        if (value == null) return 0;
        try {
            return Integer.parseInt(String.valueOf(value).trim());
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    private static List<String> codesOf(Object value) {
        if (!(value instanceof List<?> list)) return List.of();
        List<String> codes = new ArrayList<>();
        for (Object item : list) {
            String code = text(item);
            if (!code.isEmpty() && !codes.contains(code)) codes.add(code);
        }
        return codes;
    }

    private static String modeLabel(String mode) {
        return switch (mode == null ? "" : mode) {
            case "APPLY" -> "申请单";
            case "ITEM" -> "项目";
            case "POSITION" -> "部位";
            case "METHOD" -> "方法";
            default -> mode;
        };
    }

    /** 兼容未使用的字段引用（保持与排班侧同一时间格式）。 */
    static LocalTime timeOf(String text) {
        return LocalTime.parse(text);
    }
}
