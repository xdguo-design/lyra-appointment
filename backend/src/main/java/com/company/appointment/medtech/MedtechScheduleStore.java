package com.company.appointment.medtech;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * 医技服务组 / 排班 / 字典 / 执行工作组的主数据仓储（H2 文件库 + JdbcTemplate）。
 *
 * <p>表结构见 {@code resources/schema.sql}，种子数据见 {@code resources/data.sql}（从 EHR
 * {@code medtech_*} 表迁移）。服务组模板 → 号源惰性生成（查某日时按模板切段补齐并落库）→
 * 停诊/节假日/单段干预直接改号源行，预约侧读到的就是最终号源。
 */
@Service
public class MedtechScheduleStore {

    public static final DateTimeFormatter DATE_TEXT = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    public static final DateTimeFormatter TIME_TEXT = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final DateTimeFormatter STAMP_TIME = DateTimeFormatter.ofPattern("HHmm");
    private static final String[] WEEKDAYS = {"周一", "周二", "周三", "周四", "周五", "周六", "周日"};

    // ------------------------------------------------------------------ 模型

    /** 出诊时段：段与段之间的空档即休息。 */
    public static class Period {
        public String name;
        public LocalTime start;
        public LocalTime end;

        public Period(String name, LocalTime start, LocalTime end) {
            this.name = name == null ? "" : name;
            this.start = start;
            this.end = end;
        }

        public String getWindow() {
            return TIME_TEXT.format(start) + "-" + TIME_TEXT.format(end);
        }
    }

    /** 三渠道预约控制（门诊 / 住院 / 体检）。 */
    public static class ChannelControl {
        public boolean bookable;
        public boolean centerBookable;
        public boolean doctorBookable;
        public boolean selfBookable;
        public int bookableDays = 7;
        public int delayMinutes;
        public int releaseMinutes;
    }

    public static class GroupItem {
        public String itemCode;
        public String itemName;
        public String positionCode = "";
        public String positionName = "";
        public String methodCode = "";
        public String methodName = "";
        public int seatNum = 1;
        public boolean enabled = true;

        public GroupItem(String itemCode, String itemName, int seatNum) {
            this(itemCode, itemName, "", "", "", "", seatNum);
        }

        public GroupItem(String itemCode, String itemName, String positionCode, String positionName,
                         String methodCode, String methodName, int seatNum) {
            this.itemCode = itemCode;
            this.itemName = itemName;
            this.positionCode = positionCode == null ? "" : positionCode;
            this.positionName = positionName == null ? "" : positionName;
            this.methodCode = methodCode == null ? "" : methodCode;
            this.methodName = methodName == null ? "" : methodName;
            this.seatNum = seatNum;
        }
    }

    public static class Notice {
        public String noticeCode;
        public String noticeContent;
        public boolean enabled = true;

        public Notice(String noticeCode, String noticeContent, boolean enabled) {
            this.noticeCode = noticeCode;
            this.noticeContent = noticeContent;
            this.enabled = enabled;
        }
    }

    public static class GroupStaff {
        public String staffCode;
        public String displayName;

        public GroupStaff(String staffCode, String displayName) {
            this.staffCode = staffCode;
            this.displayName = displayName;
        }
    }

    public static class DeptScope {
        public String channel;
        public String mode = "WHITELIST";
        public List<String> deptCodes = new ArrayList<>();

        public DeptScope(String channel) {
            this.channel = channel;
        }
    }

    /** 服务组（= 排班模板 + 维护面）。 */
    public static class Group {
        public String groupCode;
        public String groupName;
        public String execOrg;
        public String execWorkgroupCode;
        public String deviceType;
        public String address;
        public String appointType = "TIMESLOT"; // TIMESLOT | REALTIME
        public String appointMode = "APPLY";    // APPLY | ITEM | POSITION | METHOD
        public int seatNum = 1;
        public int appointDays = 7;
        public int delayAppointMinutes;
        public int slotMinutes = 30;
        public int slotCapacity = 1;
        public LocalTime workStart = LocalTime.of(8, 0);
        public LocalTime workEnd = LocalTime.of(17, 0);
        public LocalTime restStart = LocalTime.of(12, 0);
        public LocalTime restEnd = LocalTime.of(13, 30);
        public List<Period> periods = new ArrayList<>();
        public String periodDefs;
        public boolean enabled = true;
        public boolean autoEnabled;
        public String autoSource = "TEMPLATE";
        public int autoLeadDays;
        public String matchRule = "pass";
        public int matchPriority = 1;
        public ChannelControl opd = new ChannelControl();
        public ChannelControl ipd = new ChannelControl();
        public ChannelControl chk = new ChannelControl();
        public List<GroupItem> items = new ArrayList<>();
        public List<Notice> notices = new ArrayList<>();
        public List<GroupStaff> staff = new ArrayList<>();
        public final Map<String, DeptScope> deptScopes = new LinkedHashMap<>();

        public Group(String groupCode, String groupName, String execOrg) {
            this.groupCode = groupCode;
            this.groupName = groupName;
            this.execOrg = execOrg;
            this.deptScopes.put("OPD", new DeptScope("OPD"));
            this.deptScopes.put("IPD", new DeptScope("IPD"));
        }

        /** 上下班 + 午休四值快捷设置。 */
        public Group timeTable(LocalTime workStart, LocalTime workEnd, LocalTime restStart, LocalTime restEnd) {
            this.workStart = workStart;
            this.workEnd = workEnd;
            this.restStart = restStart;
            this.restEnd = restEnd;
            return this;
        }

        // ---- 兼容既有预约页面的字段（code/name/poolType/capacity/cutoffMin） ----

        public String getCode() { return groupCode; }
        public String getName() { return groupName; }
        public String getPoolType() { return isQuantityPool() ? "数量池" : "占位池"; }
        public int getCapacity() { return slotCapacity; }
        public int getCutoffMin() { return delayAppointMinutes; }

        public boolean isQuantityPool() { return "TIMESLOT".equals(appointType); }

        public String getAppointTypeLabel() {
            return isQuantityPool() ? "时段（数量池）" : "时长（占位池）";
        }

        public String getPoolLabel() { return isQuantityPool() ? "数量池" : "占位池"; }

        public String getAppointModeLabel() {
            return switch (appointMode) {
                case "APPLY" -> "申请单";
                case "ITEM" -> "项目";
                case "POSITION" -> "部位";
                case "METHOD" -> "方法";
                default -> appointMode;
            };
        }

        public String getAutoSourceLabel() {
            return "LAST_WEEK".equals(autoSource) ? "按上周同期" : "使用服务组模板";
        }

        public String getWorkWindow() {
            return TIME_TEXT.format(workStart) + "-" + TIME_TEXT.format(workEnd);
        }

        public String getRestWindow() {
            return restStart == null || restEnd == null ? "" : TIME_TEXT.format(restStart) + "-" + TIME_TEXT.format(restEnd);
        }

        /** 出诊时段行（列表/时段带按段展示用）。 */
        public List<Map<String, Object>> getPeriods() {
            List<Map<String, Object>> rows = new ArrayList<>();
            for (Period period : periods) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("name", period.name);
                row.put("start", TIME_TEXT.format(period.start));
                row.put("end", TIME_TEXT.format(period.end));
                row.put("window", period.getWindow());
                rows.add(row);
            }
            return rows;
        }

        public String getWorkStart() { return TIME_TEXT.format(workStart); }
        public String getWorkEnd() { return TIME_TEXT.format(workEnd); }
        public String getRestStart() { return restStart == null ? null : TIME_TEXT.format(restStart); }
        public String getRestEnd() { return restEnd == null ? null : TIME_TEXT.format(restEnd); }

        public int getItemCount() { return items.size(); }
        public int getNoticeCount() { return notices.size(); }
        public int getStaffCount() { return staff.size(); }

        public String getItemNames() {
            return String.join("、", items.stream().map(item -> item.itemName).toList());
        }

        // ---- 渠道控制平铺字段 ----

        public boolean isOpdBookable() { return opd.bookable; }
        public boolean isOpdCenterBookable() { return opd.centerBookable; }
        public boolean isOpdDoctorBookable() { return opd.doctorBookable; }
        public boolean isOpdSelfBookable() { return opd.selfBookable; }
        public int getOpdBookableDays() { return opd.bookableDays; }
        public int getOpdDelayMinutes() { return opd.delayMinutes; }
        public int getOpdReleaseMinutes() { return opd.releaseMinutes; }

        public boolean isIpdBookable() { return ipd.bookable; }
        public boolean isIpdCenterBookable() { return ipd.centerBookable; }
        public boolean isIpdClinicalBookable() { return ipd.doctorBookable; }
        public boolean isIpdSelfBookable() { return ipd.selfBookable; }
        public int getIpdBookableDays() { return ipd.bookableDays; }
        public int getIpdDelayMinutes() { return ipd.delayMinutes; }
        public int getIpdReleaseMinutes() { return ipd.releaseMinutes; }

        public boolean isChkBookable() { return chk.bookable; }
        public boolean isChkCenterBookable() { return chk.centerBookable; }
        public boolean isChkSelfBookable() { return chk.selfBookable; }
        public int getChkBookableDays() { return chk.bookableDays; }
        public int getChkDelayMinutes() { return chk.delayMinutes; }
        public int getChkReleaseMinutes() { return chk.releaseMinutes; }
    }

    /** 号源时段。 */
    public static class Slot {
        public String slotCode;
        public String groupCode;
        public String date;
        public LocalTime startTime;
        public LocalTime endTime;
        public int canNum;
        public int reservedNum;
        public boolean reservedFlag;
        public String slotStatus = "OPEN";
        public String lockedBy;

        public Slot(String slotCode, String groupCode, String date, LocalTime startTime, LocalTime endTime, int canNum) {
            this.slotCode = slotCode;
            this.groupCode = groupCode;
            this.date = date;
            this.startTime = startTime;
            this.endTime = endTime;
            this.canNum = canNum;
        }

        // ---- 兼容既有预约页面（id/time/remain/total） ----

        public String getId() { return slotCode; }
        public String getTime() { return TIME_TEXT.format(startTime) + "-" + TIME_TEXT.format(endTime); }
        public int getRemain() { return Math.max(canNum - reservedNum, 0); }
        public int getTotal() { return canNum; }
        public String getStartTime() { return TIME_TEXT.format(startTime); }
        public String getEndTime() { return TIME_TEXT.format(endTime); }
        public boolean isOpen() { return !"SUSPENDED".equals(slotStatus); }
        public boolean isLocked() { return lockedBy != null && !lockedBy.isBlank(); }

        public String getStatusText() {
            if (isLocked()) return "已锁定";
            return isOpen() ? "可约" : "已停用";
        }
    }

    public static class ClosedDay {
        public String closedDate;
        public String reason;

        public ClosedDay(String closedDate, String reason) {
            this.closedDate = closedDate;
            this.reason = reason;
        }
    }

    public static class Holiday {
        public String date;
        public String holiday;
        public String reason;

        public Holiday(String date, String holiday, String reason) {
            this.date = date;
            this.holiday = holiday;
            this.reason = reason;
        }

        public String getWeekday() { return weekdayLabel(LocalDate.parse(date)); }
    }

    public static class DeviceType {
        public String typeCode;
        public String typeName;
        public boolean enabled;

        public DeviceType(String typeCode, String typeName, boolean enabled) {
            this.typeCode = typeCode;
            this.typeName = typeName;
            this.enabled = enabled;
        }
    }

    public static class DictEntry {
        public String code;
        public String name;
        public boolean enabled;

        public DictEntry(String code, String name, boolean enabled) {
            this.code = code;
            this.name = name;
            this.enabled = enabled;
        }
    }

    public static class ExecWorkgroup {
        public String workgroupCode;
        public String workgroupName;
        public String sourceDeptCode;
        public String sourceDeptName;

        public ExecWorkgroup(String workgroupCode, String workgroupName, String sourceDeptCode, String sourceDeptName) {
            this.workgroupCode = workgroupCode;
            this.workgroupName = workgroupName;
            this.sourceDeptCode = sourceDeptCode;
            this.sourceDeptName = sourceDeptName;
        }
    }

    public static class StaffDirectoryRow {
        public String staffCode;
        public String displayName;

        public StaffDirectoryRow(String staffCode, String displayName) {
            this.staffCode = staffCode;
            this.displayName = displayName;
        }
    }

    // ------------------------------------------------------------------ 状态

    private final JdbcTemplate jdbc;

    public MedtechScheduleStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static String weekdayLabel(LocalDate date) {
        return WEEKDAYS[date.getDayOfWeek().getValue() - 1];
    }

    // ------------------------------------------------------------------ 服务组

    public List<Group> listGroups() {
        return jdbc.query("SELECT * FROM medtech_service_group ORDER BY group_code", (rs, i) -> mapGroup(rs));
    }

    public Optional<Group> findGroup(String groupCode) {
        List<Group> rows = jdbc.query("SELECT * FROM medtech_service_group WHERE group_code = ?",
                (rs, i) -> mapGroup(rs), groupCode);
        return rows.stream().findFirst();
    }

    public Group requireGroup(String groupCode) {
        return findGroup(groupCode).orElseThrow(() -> new IllegalArgumentException("服务组不存在：" + groupCode));
    }

    private Group mapGroup(java.sql.ResultSet rs) throws java.sql.SQLException {
        Group group = new Group(rs.getString("group_code"), rs.getString("group_name"), rs.getString("exec_org"));
        group.execWorkgroupCode = rs.getString("exec_workgroup_code");
        group.deviceType = rs.getString("device_type");
        group.address = rs.getString("address");
        group.appointType = rs.getString("appoint_type");
        group.appointMode = rs.getString("appoint_mode");
        group.seatNum = rs.getInt("seat_num");
        group.appointDays = rs.getInt("appoint_days");
        group.delayAppointMinutes = rs.getInt("delay_appoint_minutes");
        group.slotMinutes = rs.getInt("slot_minutes");
        group.slotCapacity = rs.getInt("slot_capacity");
        group.workStart = parseTimeOr(rs.getString("work_start"), LocalTime.of(8, 0));
        group.workEnd = parseTimeOr(rs.getString("work_end"), LocalTime.of(17, 0));
        group.restStart = parseTimeOrNull(rs.getString("rest_start"));
        group.restEnd = parseTimeOrNull(rs.getString("rest_end"));
        group.periodDefs = rs.getString("period_defs");
        group.periods = decodePeriods(group.periodDefs);
        group.enabled = rs.getBoolean("enabled");
        group.autoEnabled = rs.getBoolean("auto_enabled");
        group.autoSource = rs.getString("auto_source");
        group.autoLeadDays = rs.getInt("auto_lead_days");
        group.matchRule = rs.getString("match_rule");
        group.matchPriority = rs.getInt("match_priority");
        applyChannel(group.opd, rs, "opd");
        applyChannel(group.ipd, rs, "ipd");
        applyChannel(group.chk, rs, "chk");
        // 子表
        group.items = listItems(group.groupCode);
        group.notices = listNotices(group.groupCode);
        group.staff = listStaff(group.groupCode);
        group.deptScopes.put("OPD", loadScope(group.groupCode, "OPD"));
        group.deptScopes.put("IPD", loadScope(group.groupCode, "IPD"));
        return group;
    }

    private static void applyChannel(ChannelControl channel, java.sql.ResultSet rs, String prefix)
            throws java.sql.SQLException {
        channel.bookable = rs.getBoolean(prefix + "_bookable");
        channel.centerBookable = rs.getBoolean(prefix + "_center_bookable");
        String doctorColumn = "ipd".equals(prefix) ? "ipd_clinical_bookable" : prefix + "_doctor_bookable";
        if (columnExists(rs, doctorColumn)) {
            channel.doctorBookable = rs.getBoolean(doctorColumn);
        }
        channel.selfBookable = rs.getBoolean(prefix + "_self_bookable");
        channel.bookableDays = rs.getInt(prefix + "_bookable_days");
        channel.delayMinutes = rs.getInt(prefix + "_delay_minutes");
        channel.releaseMinutes = rs.getInt(prefix + "_release_minutes");
    }

    /** 体检渠道没有 doctor 列，用元数据判断避免 SQL 报错。 */
    private static boolean columnExists(java.sql.ResultSet rs, String column) {
        try {
            rs.getObject(column);
            return true;
        } catch (java.sql.SQLException e) {
            return false;
        }
    }

    public void saveGroup(Group group) {
        jdbc.update("""
                MERGE INTO medtech_service_group (
                    group_code, group_name, exec_org, exec_workgroup_code, device_type, address,
                    appoint_type, appoint_mode, seat_num, appoint_days, delay_appoint_minutes,
                    slot_minutes, slot_capacity, work_start, work_end, rest_start, rest_end, period_defs,
                    enabled, auto_enabled, auto_source, auto_lead_days, match_rule, match_priority,
                    opd_bookable, opd_center_bookable, opd_doctor_bookable, opd_self_bookable,
                    opd_bookable_days, opd_delay_minutes, opd_release_minutes,
                    ipd_bookable, ipd_center_bookable, ipd_clinical_bookable, ipd_self_bookable,
                    ipd_bookable_days, ipd_delay_minutes, ipd_release_minutes,
                    chk_bookable, chk_center_bookable, chk_self_bookable,
                    chk_bookable_days, chk_delay_minutes, chk_release_minutes
                ) KEY (group_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,
                    ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                group.groupCode, group.groupName, group.execOrg, group.execWorkgroupCode, group.deviceType,
                group.address, group.appointType, group.appointMode, group.seatNum, group.appointDays,
                group.delayAppointMinutes, group.slotMinutes, group.slotCapacity,
                TIME_TEXT.format(group.workStart), TIME_TEXT.format(group.workEnd),
                group.restStart == null ? null : TIME_TEXT.format(group.restStart),
                group.restEnd == null ? null : TIME_TEXT.format(group.restEnd),
                group.periodDefs, group.enabled, group.autoEnabled, group.autoSource, group.autoLeadDays,
                group.matchRule, group.matchPriority,
                group.opd.bookable, group.opd.centerBookable, group.opd.doctorBookable, group.opd.selfBookable,
                group.opd.bookableDays, group.opd.delayMinutes, group.opd.releaseMinutes,
                group.ipd.bookable, group.ipd.centerBookable, group.ipd.doctorBookable, group.ipd.selfBookable,
                group.ipd.bookableDays, group.ipd.delayMinutes, group.ipd.releaseMinutes,
                group.chk.bookable, group.chk.centerBookable, group.chk.selfBookable,
                group.chk.bookableDays, group.chk.delayMinutes, group.chk.releaseMinutes);
    }

    // ------------------------------------------------------------------ 检查项目 / 注意事项 / 人员

    public List<GroupItem> listItems(String groupCode) {
        return jdbc.query("SELECT * FROM medtech_service_group_item WHERE group_code = ? ORDER BY item_code",
                (rs, i) -> new GroupItem(
                        rs.getString("item_code"),
                        rs.getString("item_name"),
                        rs.getString("position_code"),
                        rs.getString("position_name"),
                        rs.getString("method_code"),
                        rs.getString("method_name"),
                        rs.getInt("seat_num")),
                groupCode);
    }

    /** 整体替换项目清单（保存模板时用）；items 为 null 表示不改动。 */
    @Transactional
    public void replaceItems(String groupCode, List<GroupItem> items) {
        jdbc.update("DELETE FROM medtech_service_group_item WHERE group_code = ?", groupCode);
        for (GroupItem item : items) {
            jdbc.update("INSERT INTO medtech_service_group_item (group_code, item_code, item_name, "
                            + "position_code, position_name, method_code, method_name, seat_num, enabled) "
                            + "VALUES (?,?,?,?,?,?,?,?,?)",
                    groupCode, item.itemCode, item.itemName,
                    blankToNull(item.positionCode), blankToNull(item.positionName),
                    blankToNull(item.methodCode), blankToNull(item.methodName),
                    item.seatNum, item.enabled);
        }
    }

    public void saveItem(String groupCode, GroupItem item) {
        jdbc.update("MERGE INTO medtech_service_group_item (group_code, item_code, item_name, "
                        + "position_code, position_name, method_code, method_name, seat_num, enabled) "
                        + "KEY (group_code, item_code) VALUES (?,?,?,?,?,?,?,?,?)",
                groupCode, item.itemCode, item.itemName,
                blankToNull(item.positionCode), blankToNull(item.positionName),
                blankToNull(item.methodCode), blankToNull(item.methodName),
                item.seatNum, item.enabled);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    public boolean deleteItem(String groupCode, String itemCode) {
        return jdbc.update("DELETE FROM medtech_service_group_item WHERE group_code = ? AND item_code = ?",
                groupCode, itemCode) > 0;
    }

    public List<Notice> listNotices(String groupCode) {
        return jdbc.query("SELECT * FROM medtech_group_notice WHERE group_code = ? ORDER BY notice_code",
                (rs, i) -> new Notice(rs.getString("notice_code"), rs.getString("notice_content"),
                        rs.getBoolean("enabled")),
                groupCode);
    }

    public void saveNotice(String groupCode, Notice notice) {
        jdbc.update("MERGE INTO medtech_group_notice (group_code, notice_code, notice_content, enabled) "
                + "KEY (group_code, notice_code) VALUES (?,?,?,?)",
                groupCode, notice.noticeCode, notice.noticeContent, notice.enabled);
    }

    public boolean deleteNotice(String groupCode, String noticeCode) {
        return jdbc.update("DELETE FROM medtech_group_notice WHERE group_code = ? AND notice_code = ?",
                groupCode, noticeCode) > 0;
    }

    public List<GroupStaff> listStaff(String groupCode) {
        return jdbc.query("SELECT s.group_code, s.staff_code, d.display_name "
                        + "FROM medtech_group_staff s LEFT JOIN medtech_staff_directory d ON d.staff_code = s.staff_code "
                        + "WHERE s.group_code = ? ORDER BY s.staff_code",
                (rs, i) -> new GroupStaff(rs.getString("staff_code"), rs.getString("display_name")),
                groupCode);
    }

    public List<StaffDirectoryRow> staffDirectory() {
        return jdbc.query("SELECT * FROM medtech_staff_directory ORDER BY staff_code",
                (rs, i) -> new StaffDirectoryRow(rs.getString("staff_code"), rs.getString("display_name")));
    }

    @Transactional
    public void replaceStaff(String groupCode, List<String> staffCodes) {
        jdbc.update("DELETE FROM medtech_group_staff WHERE group_code = ?", groupCode);
        for (String code : staffCodes) {
            jdbc.update("INSERT INTO medtech_group_staff (group_code, staff_code) VALUES (?,?)", groupCode, code);
        }
    }

    // ------------------------------------------------------------------ 科室范围

    private DeptScope loadScope(String groupCode, String channel) {
        DeptScope scope = new DeptScope(channel);
        List<String> codes = new ArrayList<>();
        List<String> modes = jdbc.query("SELECT mode, dept_code FROM medtech_group_dept "
                        + "WHERE group_code = ? AND channel = ? ORDER BY dept_code",
                (rs, i) -> {
                    codes.add(rs.getString("dept_code"));
                    return rs.getString("mode");
                }, groupCode, channel);
        if (!modes.isEmpty() && modes.get(0) != null) scope.mode = modes.get(0);
        scope.deptCodes = codes;
        return scope;
    }

    public List<Map<String, Object>> listDeptScope(String groupCode, String channel) {
        return jdbc.query("SELECT * FROM medtech_group_dept WHERE group_code = ? AND channel = ? ORDER BY dept_code",
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("groupCode", rs.getString("group_code"));
                    row.put("channel", rs.getString("channel"));
                    row.put("deptCode", rs.getString("dept_code"));
                    row.put("mode", rs.getString("mode"));
                    row.put("enabled", rs.getBoolean("enabled"));
                    return row;
                }, groupCode, channel);
    }

    @Transactional
    public void replaceDeptScope(String groupCode, String channel, String mode, List<String> deptCodes) {
        jdbc.update("DELETE FROM medtech_group_dept WHERE group_code = ? AND channel = ?", groupCode, channel);
        for (String code : deptCodes) {
            jdbc.update("INSERT INTO medtech_group_dept (group_code, channel, dept_code, mode, enabled) "
                    + "VALUES (?,?,?,?,TRUE)", groupCode, channel, code, mode);
        }
    }

    // ------------------------------------------------------------------ 号源

    private static String slotCodeOf(String groupCode, LocalDate date, LocalTime start) {
        return groupCode + "-" + STAMP.format(date) + "-" + STAMP_TIME.format(start);
    }

    /** 按模板切某日号源（纯计算，不落库）。 */
    private List<Slot> planSlots(Group group, LocalDate date) {
        List<Slot> planned = new ArrayList<>();
        int step = Math.max(group.slotMinutes, 5);
        if (!group.periods.isEmpty()) {
            for (Period period : group.periods) {
                appendSlots(planned, group, date, period.start, period.end, step);
            }
        } else {
            appendSlots(planned, group, date, group.workStart, group.workEnd, step);
        }
        return planned;
    }

    private void appendSlots(List<Slot> out, Group group, LocalDate date, LocalTime from, LocalTime to, int step) {
        if (from == null || to == null) return;
        LocalTime cursor = from;
        while (!cursor.plusMinutes(step).isAfter(to)) {
            LocalTime end = cursor.plusMinutes(step);
            if (!inRest(group, cursor, end)) {
                int capacity = group.isQuantityPool() ? Math.max(group.slotCapacity, 0) : 1;
                out.add(new Slot(slotCodeOf(group.groupCode, date, cursor), group.groupCode,
                        DATE_TEXT.format(date), cursor, end, capacity));
            }
            cursor = end;
        }
    }

    private static boolean inRest(Group group, LocalTime start, LocalTime end) {
        if (group.restStart == null || group.restEnd == null) return false;
        return start.isBefore(group.restEnd) && group.restStart.isBefore(end);
    }

    public boolean hasSchedule(String groupCode, LocalDate date) {
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM medtech_schedule_slot WHERE group_code = ? AND date_text = ?",
                Integer.class, groupCode, DATE_TEXT.format(date));
        return count != null && count > 0;
    }

    /**
     * 按模板补齐某日号源（幂等补齐缺失段，不覆盖已有行）。
     *
     * <p>用「补齐缺失 slotCode」而不是「整天跳过」：恢复出诊/取消节假日后，当天可能只残留
     * 已预约的少数组时段，按整天判断会误判为「已排班」导致补齐被跳过。已存在的行（含管理员
     * 主动停用的 SUSPENDED 段）一律不动，补齐只新建缺失的模板段。
     */
    @Transactional
    public void ensureSchedule(Group group, LocalDate date) {
        if (isClosed(group.groupCode, date)) return;
        if (holidayOf(group.groupCode, date).filter(h -> "HOLIDAY".equals(h.holiday)).isPresent()) return;
        Set<String> existing = new LinkedHashSet<>(jdbc.queryForList(
                "SELECT slot_code FROM medtech_schedule_slot WHERE group_code = ? AND date_text = ?",
                String.class, group.groupCode, DATE_TEXT.format(date)));
        for (Slot slot : planSlots(group, date)) {
            if (existing.contains(slot.slotCode)) continue;
            jdbc.update("INSERT INTO medtech_schedule_slot (slot_code, group_code, date_text, start_time, end_time, "
                            + "can_num, reserved_num, reserved_flag, slot_status, locked_by) "
                            + "VALUES (?,?,?,?,?,?,?,?,?,?)",
                    slot.slotCode, slot.groupCode, slot.date, TIME_TEXT.format(slot.startTime),
                    TIME_TEXT.format(slot.endTime), slot.canNum, 0, false, "OPEN", null);
        }
    }

    public List<Slot> findSlots(String groupCode, LocalDate date) {
        return jdbc.query("SELECT * FROM medtech_schedule_slot WHERE group_code = ? AND date_text = ? "
                        + "ORDER BY start_time",
                (rs, i) -> mapSlot(rs), groupCode, DATE_TEXT.format(date));
    }

    private static Slot mapSlot(java.sql.ResultSet rs) throws java.sql.SQLException {
        Slot slot = new Slot(rs.getString("slot_code"), rs.getString("group_code"), rs.getString("date_text"),
                parseTimeOr(rs.getString("start_time"), LocalTime.MIN),
                parseTimeOr(rs.getString("end_time"), LocalTime.MIN),
                rs.getInt("can_num"));
        slot.reservedNum = rs.getInt("reserved_num");
        slot.reservedFlag = rs.getBoolean("reserved_flag");
        slot.slotStatus = rs.getString("slot_status");
        slot.lockedBy = rs.getString("locked_by");
        return slot;
    }

    public List<Slot> allSlots() {
        return jdbc.query("SELECT * FROM medtech_schedule_slot ORDER BY slot_code", (rs, i) -> mapSlot(rs));
    }

    public Optional<Slot> findSlot(String slotCode) {
        List<Slot> rows = jdbc.query("SELECT * FROM medtech_schedule_slot WHERE slot_code = ?",
                (rs, i) -> mapSlot(rs), slotCode);
        return rows.stream().findFirst();
    }

    public Slot requireSlot(String slotCode) {
        return findSlot(slotCode).orElseThrow(() -> new IllegalArgumentException("号源时段不存在：" + slotCode));
    }

    /** 预约扣号：单条 UPDATE 保证并发下不超卖。 */
    public synchronized boolean reserve(String slotCode, String operator) {
        int updated = jdbc.update("UPDATE medtech_schedule_slot SET reserved_num = reserved_num + 1, "
                        + "reserved_flag = (reserved_num + 1 >= can_num) "
                        + "WHERE slot_code = ? AND slot_status = 'OPEN' "
                        + "AND (locked_by IS NULL OR locked_by = ?) "
                        + "AND reserved_num < can_num",
                slotCode, operator);
        return updated > 0;
    }

    /** 释放号源（取消预约/改约回补）。 */
    public synchronized void release(String slotCode) {
        jdbc.update("UPDATE medtech_schedule_slot SET reserved_num = CASE WHEN reserved_num > 0 "
                + "THEN reserved_num - 1 ELSE 0 END, "
                + "reserved_flag = CASE WHEN reserved_num - 1 >= can_num THEN TRUE ELSE FALSE END "
                + "WHERE slot_code = ?", slotCode);
    }

    /** 按服务组 + 日期 + 时间段文本找回号源（旧数据只有文本）。 */
    public Optional<Slot> findByWindow(String groupCode, String date, String window) {
        return jdbc.query("SELECT * FROM medtech_schedule_slot WHERE group_code = ? AND date_text = ?",
                        (rs, i) -> mapSlot(rs), groupCode, date).stream()
                .filter(slot -> slot.getTime().equals(window))
                .findFirst();
    }

    // ------------------------------------------------------------------ 停诊 / 节假日

    public boolean isClosed(String groupCode, LocalDate date) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM medtech_closed_day "
                + "WHERE group_code = ? AND closed_date = ?", Integer.class, groupCode, DATE_TEXT.format(date));
        return count != null && count > 0;
    }

    public List<ClosedDay> listClosedDays(String groupCode) {
        return jdbc.query("SELECT * FROM medtech_closed_day WHERE group_code = ? ORDER BY closed_date",
                (rs, i) -> new ClosedDay(rs.getString("closed_date"), rs.getString("reason")), groupCode);
    }

    public void closeDay(String groupCode, LocalDate date, String reason) {
        jdbc.update("MERGE INTO medtech_closed_day (group_code, closed_date, reason) KEY (group_code, closed_date) "
                        + "VALUES (?,?,?)",
                groupCode, DATE_TEXT.format(date), reason == null || reason.isBlank() ? null : reason);
    }

    public void reopenDay(String groupCode, LocalDate date) {
        jdbc.update("DELETE FROM medtech_closed_day WHERE group_code = ? AND closed_date = ?",
                groupCode, DATE_TEXT.format(date));
    }

    public List<Holiday> listHolidays(String groupCode) {
        return jdbc.query("SELECT * FROM medtech_group_holiday WHERE group_code = ? ORDER BY date_text",
                (rs, i) -> new Holiday(rs.getString("date_text"), rs.getString("holiday"), rs.getString("reason")),
                groupCode);
    }

    public Optional<Holiday> holidayOf(String groupCode, LocalDate date) {
        List<Holiday> rows = jdbc.query("SELECT * FROM medtech_group_holiday WHERE group_code = ? AND date_text = ?",
                (rs, i) -> new Holiday(rs.getString("date_text"), rs.getString("holiday"), rs.getString("reason")),
                groupCode, DATE_TEXT.format(date));
        return rows.stream().findFirst();
    }

    public void saveHoliday(String groupCode, LocalDate date, String type, String reason) {
        jdbc.update("MERGE INTO medtech_group_holiday (group_code, date_text, holiday, reason) "
                        + "KEY (group_code, date_text) VALUES (?,?,?,?)",
                groupCode, DATE_TEXT.format(date), type, reason);
    }

    public void removeHoliday(String groupCode, LocalDate date) {
        jdbc.update("DELETE FROM medtech_group_holiday WHERE group_code = ? AND date_text = ?",
                groupCode, DATE_TEXT.format(date));
    }

    /** 停诊整天：撤掉未占用时段，已占用时段置为停用（不直接删掉患者的号）。 */
    @Transactional
    public Map<String, Object> closeDayAndSuspend(String groupCode, LocalDate date, String reason) {
        closeDay(groupCode, date, reason);
        String day = DATE_TEXT.format(date);
        int suspended = jdbc.update("UPDATE medtech_schedule_slot SET slot_status = 'SUSPENDED' "
                + "WHERE group_code = ? AND date_text = ? AND reserved_num > 0", groupCode, day);
        jdbc.update("DELETE FROM medtech_schedule_slot WHERE group_code = ? AND date_text = ? AND reserved_num = 0",
                groupCode, day);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("date", day);
        result.put("suspendedSlots", suspended);
        return result;
    }

    public String updateSlotStatus(String slotCode, String status) {
        String target = "SUSPENDED".equalsIgnoreCase(status) ? "SUSPENDED" : "OPEN";
        jdbc.update("UPDATE medtech_schedule_slot SET slot_status = ? WHERE slot_code = ?", target, slotCode);
        return target;
    }

    public void updateSlotCapacity(String slotCode, int canNum) {
        jdbc.update("UPDATE medtech_schedule_slot SET can_num = ?, reserved_flag = (reserved_num >= ?) "
                + "WHERE slot_code = ?", canNum, canNum, slotCode);
    }

    public void lockSlot(String slotCode, String operator) {
        jdbc.update("UPDATE medtech_schedule_slot SET locked_by = ? WHERE slot_code = ?", operator, slotCode);
    }

    public void unlockSlot(String slotCode) {
        jdbc.update("UPDATE medtech_schedule_slot SET locked_by = NULL WHERE slot_code = ?", slotCode);
    }

    /** 抄上周同日号源（号源清零）。返回复制条数。 */
    @Transactional
    public int copyLastWeekSlots(Group group, LocalDate target) {
        if (isClosed(group.groupCode, target) || hasSchedule(group.groupCode, target)) return 0;
        if (holidayOf(group.groupCode, target).filter(h -> "HOLIDAY".equals(h.holiday)).isPresent()) return 0;
        LocalDate source = target.minusWeeks(1);
        List<Slot> sourceSlots = findSlots(group.groupCode, source);
        if (sourceSlots.isEmpty()) return 0;
        String sourceStamp = STAMP.format(source);
        String targetStamp = STAMP.format(target);
        for (Slot slot : sourceSlots) {
            String code = slot.slotCode.replace(sourceStamp, targetStamp);
            jdbc.update("INSERT INTO medtech_schedule_slot (slot_code, group_code, date_text, start_time, end_time, "
                            + "can_num, reserved_num, reserved_flag, slot_status, locked_by) "
                            + "VALUES (?,?,?,?,?,?,0,FALSE,'OPEN',NULL)",
                    code, group.groupCode, DATE_TEXT.format(target), TIME_TEXT.format(slot.startTime),
                    TIME_TEXT.format(slot.endTime), slot.canNum);
        }
        return sourceSlots.size();
    }

    // ------------------------------------------------------------------ 字典

    public List<DeviceType> listDeviceTypes() {
        return jdbc.query("SELECT * FROM medtech_device_type ORDER BY sort_no, type_code",
                (rs, i) -> new DeviceType(rs.getString("type_code"), rs.getString("type_name"),
                        rs.getBoolean("enabled")));
    }

    public Optional<DeviceType> findDeviceType(String typeCode) {
        List<DeviceType> rows = jdbc.query("SELECT * FROM medtech_device_type WHERE type_code = ?",
                (rs, i) -> new DeviceType(rs.getString("type_code"), rs.getString("type_name"),
                        rs.getBoolean("enabled")), typeCode);
        return rows.stream().findFirst();
    }

    public DeviceType saveDeviceType(String typeCode, String typeName, Boolean enabled) {
        DeviceType existing = findDeviceType(typeCode).orElse(null);
        boolean effectiveEnabled = enabled == null ? (existing == null || existing.enabled) : enabled;
        int sortNo = existing == null ? (int) parseLongOrZero(typeCode) : 0;
        jdbc.update("MERGE INTO medtech_device_type (type_code, type_name, enabled, sort_no) "
                        + "KEY (type_code) VALUES (?,?,?,?)",
                typeCode, typeName, effectiveEnabled, sortNo);
        return new DeviceType(typeCode, typeName, effectiveEnabled);
    }

    private static long parseLongOrZero(String text) {
        try {
            return Long.parseLong(text);
        } catch (RuntimeException e) {
            return 0;
        }
    }

    public List<DictEntry> listPositions(String typeCode) {
        return jdbc.query("SELECT * FROM medtech_device_position WHERE device_code = ? ORDER BY sort_no, position_code",
                (rs, i) -> new DictEntry(rs.getString("position_code"), rs.getString("position_name"),
                        rs.getBoolean("enabled")), typeCode);
    }

    public List<DictEntry> listMethods(String typeCode) {
        return jdbc.query("SELECT * FROM medtech_device_method WHERE device_code = ? ORDER BY sort_no, method_code",
                (rs, i) -> new DictEntry(rs.getString("method_code"), rs.getString("method_name"),
                        rs.getBoolean("enabled")), typeCode);
    }

    public DictEntry saveEntry(boolean position, String typeCode, String code, String name, Boolean enabled) {
        String table = position ? "medtech_device_position" : "medtech_device_method";
        String codeColumn = position ? "position_code" : "method_code";
        String nameColumn = position ? "position_name" : "method_name";
        Boolean existingEnabled = jdbc.query("SELECT enabled FROM " + table
                        + " WHERE device_code = ? AND " + codeColumn + " = ?",
                rs -> rs.next() ? rs.getBoolean("enabled") : null, typeCode, code);
        boolean effectiveEnabled = enabled == null ? (existingEnabled == null || existingEnabled) : enabled;
        jdbc.update("MERGE INTO " + table + " (device_code, " + codeColumn + ", " + nameColumn
                        + ", enabled, sort_no) KEY (device_code, " + codeColumn + ") VALUES (?,?,?,?,COALESCE(("
                        + "SELECT sort_no FROM " + table + " WHERE device_code = ? AND " + codeColumn
                        + " = ?), 0))",
                typeCode, code, name, effectiveEnabled, typeCode, code);
        return new DictEntry(code, name, effectiveEnabled);
    }

    public boolean deleteEntry(boolean position, String typeCode, String code) {
        String table = position ? "medtech_device_position" : "medtech_device_method";
        String codeColumn = position ? "position_code" : "method_code";
        return jdbc.update("DELETE FROM " + table + " WHERE device_code = ? AND " + codeColumn + " = ?",
                typeCode, code) > 0;
    }

    // ------------------------------------------------------------------ 执行工作组

    public List<ExecWorkgroup> listExecWorkgroups() {
        return jdbc.query("SELECT * FROM medtech_exec_workgroup ORDER BY workgroup_code",
                (rs, i) -> new ExecWorkgroup(rs.getString("workgroup_code"), rs.getString("workgroup_name"),
                        rs.getString("source_dept_code"), rs.getString("source_dept_name")));
    }

    /** 同设备类型下占位内容不一致的其它组（PRD FR-6）。 */
    public List<Group> conflictingAppointModeGroups(String groupCode, String deviceType, String appointMode) {
        if (deviceType == null || deviceType.isBlank()) return List.of();
        return jdbc.query("SELECT * FROM medtech_service_group WHERE device_type = ? AND group_code <> ? "
                                + "AND appoint_mode <> ? ORDER BY group_code",
                (rs, i) -> mapGroup(rs), deviceType, groupCode, appointMode);
    }

    /** 同执行工作组下排班口径与给定组不一致的其它组（2026-12-04 口径）。 */
    public List<Map<String, Object>> conflictingScheduleGroups(String groupCode, String workgroupCode,
                                                               String appointType, String appointMode) {
        if (workgroupCode == null || workgroupCode.isBlank()) return List.of();
        Group self = findGroup(groupCode).orElse(null);
        List<Map<String, Object>> conflicts = new ArrayList<>();
        for (Group other : listGroups()) {
            if (other.groupCode.equals(groupCode)) continue;
            if (!workgroupCode.equals(other.execWorkgroupCode)) continue;
            String difference = null;
            if (!appointType.equals(other.appointType)) {
                difference = "占位方式";
            } else if (!appointMode.equals(other.appointMode)) {
                difference = "占位内容";
            } else if (self != null && self.appointDays != other.appointDays) {
                difference = "可约天数";
            } else if (self != null && self.slotMinutes != other.slotMinutes) {
                difference = "时段长度";
            } else if (self != null && (!self.workStart.equals(other.workStart) || !self.workEnd.equals(other.workEnd))) {
                difference = "上下班时间";
            } else if (self != null && (!java.util.Objects.equals(self.restStart, other.restStart)
                    || !java.util.Objects.equals(self.restEnd, other.restEnd))) {
                difference = "午休时间";
            }
            if (difference != null) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("groupCode", other.groupCode);
                row.put("groupName", other.groupName);
                row.put("difference", difference);
                conflicts.add(row);
            }
        }
        return conflicts;
    }

    // ------------------------------------------------------------------ 节假日智能提醒

    /**
     * 节假日/串休智能提醒：只提示与国务院公布的节假日/调休相关的缺口。
     *
     * <p>口径：普通周末不提示——周末是否出诊由模板与「复制上周」决定，不需要登记串休。
     * 只保留两类真实缺口：① 已登记法定节假日的前后相邻工作日（连休漏登记）；
     * ② 已登记的串休上班日附近（7 天内）没有法定节假日（不像国务院调休日）。
     */
    public List<Map<String, Object>> holidaySuggestions(String groupCode, LocalDate start, LocalDate end) {
        List<Holiday> registered = listHolidays(groupCode);
        Map<String, Holiday> byDate = new LinkedHashMap<>();
        for (Holiday holiday : registered) byDate.put(holiday.date, holiday);
        List<LocalDate> holidayDates = registered.stream()
                .filter(item -> "HOLIDAY".equals(item.holiday))
                .map(item -> LocalDate.parse(item.date))
                .sorted()
                .toList();
        List<Map<String, Object>> warnings = new ArrayList<>();
        for (LocalDate holidayDate : holidayDates) {
            for (LocalDate neighbour : List.of(holidayDate.minusDays(1), holidayDate.plusDays(1))) {
                if (neighbour.isBefore(start) || neighbour.isAfter(end)) continue;
                if (byDate.containsKey(DATE_TEXT.format(neighbour))) continue;
                if (neighbour.getDayOfWeek() == java.time.DayOfWeek.SATURDAY
                        || neighbour.getDayOfWeek() == java.time.DayOfWeek.SUNDAY) {
                    continue;
                }
                Map<String, Object> warning = new LinkedHashMap<>();
                warning.put("date", DATE_TEXT.format(neighbour));
                warning.put("weekday", weekdayLabel(neighbour));
                warning.put("type", "HOLIDAY_NEIGHBOUR");
                warning.put("message", DATE_TEXT.format(neighbour) + "（" + weekdayLabel(neighbour) + "）与已登记的 "
                        + DATE_TEXT.format(holidayDate) + " 假期相邻，如国务院通知连休，请补充登记为法定节假日。");
                warnings.add(warning);
            }
        }
        for (Holiday registeredHoliday : registered) {
            if (!"MAKEUP_WORK".equals(registeredHoliday.holiday)) continue;
            LocalDate makeup = LocalDate.parse(registeredHoliday.date);
            boolean nearHoliday = holidayDates.stream()
                    .anyMatch(item -> Math.abs(java.time.temporal.ChronoUnit.DAYS.between(item, makeup)) <= 7);
            if (nearHoliday) continue;
            Map<String, Object> warning = new LinkedHashMap<>();
            warning.put("date", DATE_TEXT.format(makeup));
            warning.put("weekday", weekdayLabel(makeup));
            warning.put("type", "MAKEUP_ISOLATED");
            warning.put("message", DATE_TEXT.format(makeup) + "（" + weekdayLabel(makeup)
                    + "）登记为串休上班，但附近没有法定节假日。串休只指国务院公布的调休上班日，普通周末出诊不需要登记串休。");
            warnings.add(warning);
        }
        warnings.sort((left, right) -> String.valueOf(left.get("date")).compareTo(String.valueOf(right.get("date"))));
        return warnings;
    }

    // ------------------------------------------------------------------ JSON 行

    public Map<String, Object> groupRow(Group group) {
        return groupRow(group, LocalDate.now());
    }

    /** 排班 JSON 行（工作台/模板/日历共用）。 */
    public Map<String, Object> groupRow(Group group, LocalDate today) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("groupCode", group.groupCode);
        row.put("groupName", group.groupName);
        row.put("execOrg", group.execOrg);
        row.put("execWorkgroupCode", group.execWorkgroupCode);
        row.put("deviceType", group.deviceType);
        row.put("address", group.address);
        row.put("appointType", group.appointType);
        row.put("appointTypeLabel", group.getAppointTypeLabel());
        row.put("poolLabel", group.getPoolLabel());
        row.put("appointMode", group.appointMode);
        row.put("appointModeLabel", group.getAppointModeLabel());
        row.put("seatNum", group.seatNum);
        row.put("appointDays", group.appointDays);
        row.put("delayAppointMinutes", group.delayAppointMinutes);
        row.put("slotMinutes", group.slotMinutes);
        row.put("slotCapacity", group.slotCapacity);
        row.put("workStart", group.getWorkStart());
        row.put("workEnd", group.getWorkEnd());
        row.put("restStart", group.getRestStart());
        row.put("restEnd", group.getRestEnd());
        row.put("periodDefs", group.periodDefs);
        row.put("periods", group.getPeriods());
        row.put("workWindow", group.getWorkWindow());
        row.put("restWindow", group.getRestWindow());
        row.put("enabled", group.enabled);
        row.put("autoEnabled", group.autoEnabled);
        row.put("autoSource", group.autoSource);
        row.put("autoSourceLabel", group.getAutoSourceLabel());
        row.put("autoLeadDays", group.autoLeadDays);
        row.put("itemCount", group.items.size());
        row.put("itemNames", group.getItemNames());
        row.put("matchRule", group.matchRule);
        row.put("matchPriority", group.matchPriority);
        putChannel(row, "opd", group.opd, false);
        putChannel(row, "ipd", group.ipd, true);
        putChannel(row, "chk", group.chk, false);
        List<Slot> todaySlots = findSlots(group.groupCode, today);
        row.put("todaySlots", todaySlots.size());
        row.put("todayCapacity", todaySlots.stream().mapToInt(slot -> slot.canNum).sum());
        row.put("todayBooked", todaySlots.stream().mapToInt(slot -> slot.reservedNum).sum());
        row.put("closedDates", listClosedDays(group.groupCode).stream().map(day -> day.closedDate).toList());
        return row;
    }

    /** 三渠道预约控制平铺成 opdXxx / ipdXxx / chkXxx（住院渠道 doctor 字段叫 ipdClinicalBookable）。 */
    private static void putChannel(Map<String, Object> row, String prefix, ChannelControl channel, boolean clinicalDoctor) {
        row.put(prefix + "Bookable", channel.bookable);
        row.put(prefix + "CenterBookable", channel.centerBookable);
        row.put(prefix + (clinicalDoctor ? "ClinicalBookable" : "DoctorBookable"), channel.doctorBookable);
        row.put(prefix + "SelfBookable", channel.selfBookable);
        row.put(prefix + "BookableDays", channel.bookableDays);
        row.put(prefix + "DelayMinutes", channel.delayMinutes);
        row.put(prefix + "ReleaseMinutes", channel.releaseMinutes);
    }

    /** 号源 JSON 行。 */
    public Map<String, Object> slotRow(Group group, Slot slot) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("slotCode", slot.slotCode);
        row.put("startTime", slot.getStartTime());
        row.put("endTime", slot.getEndTime());
        row.put("canNum", slot.canNum);
        row.put("reservedNum", slot.reservedNum);
        row.put("remaining", slot.getRemain());
        row.put("reservedFlag", slot.reservedFlag);
        row.put("slotStatus", slot.slotStatus);
        row.put("open", slot.isOpen());
        row.put("lockedBy", slot.lockedBy);
        row.put("quantityPool", group.isQuantityPool());
        row.put("statusText", slot.getStatusText());
        return row;
    }

    // ------------------------------------------------------------------ 工具

    public List<LocalDate> window(LocalDate start, int days) {
        List<LocalDate> dates = new ArrayList<>();
        for (int i = 0; i < Math.max(days, 1); i++) dates.add(start.plusDays(i));
        return dates;
    }

    /** 供控制台「日期条」用：今天起 7 天。 */
    public List<String> upcomingDates() {
        List<String> list = new ArrayList<>();
        for (int i = 0; i < 7; i++) list.add(DATE_TEXT.format(LocalDate.now().plusDays(i)));
        return list;
    }

    public Set<String> knownGroupCodes() {
        return new LinkedHashSet<>(listGroups().stream().map(group -> group.groupCode).toList());
    }

    public Map<String, DeviceType> deviceTypeIndex() {
        Map<String, DeviceType> index = new LinkedHashMap<>();
        for (DeviceType type : listDeviceTypes()) index.put(type.typeCode, type);
        return index;
    }

    static String monthDay(String text) {
        return text.length() >= 10 ? text.substring(5) : text;
    }

    private static LocalTime parseTimeOr(String text, LocalTime fallback) {
        LocalTime parsed = parseTimeOrNull(text);
        return parsed == null ? fallback : parsed;
    }

    private static LocalTime parseTimeOrNull(String text) {
        if (text == null || text.isBlank()) return null;
        try {
            return LocalTime.parse(text);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** 解析出诊时段串（`上午|08:00-12:00;晚间|18:30-21:00`）。 */
    static List<Period> decodePeriods(String defs) {
        List<Period> periods = new ArrayList<>();
        if (defs == null || defs.isBlank()) return periods;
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
            if (dash <= 0 || dash == window.length() - 1) continue;
            LocalTime start = parseTimeOrNull(window.substring(0, dash).trim());
            LocalTime end = parseTimeOrNull(window.substring(dash + 1).trim());
            if (start == null || end == null) continue;
            periods.add(new Period(name, start, end));
        }
        periods.sort(Comparator.comparing(period -> period.start));
        return periods;
    }
}
