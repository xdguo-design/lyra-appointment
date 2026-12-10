package com.company.appointment.medtech;

import com.company.appointment.config.HospitalAppointmentProperties;
import com.company.appointment.ehr.EhrClient;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

/**
 * 医技预约与二次分诊领域服务：
 * 患者、就诊与医嘱主数据全部通过 {@link EhrClient} 实时读取线上 EHR 平台，无本地 Mock 假数据。
 */
@Service
public class MedtechAppointmentStore {

    public static class OpdPatient {
        public String patientId;
        public String patientName;
        public String genderAge;
        public String visitCode;
        public String workgroup;
        public boolean blacklisted;
        public String blacklistAutoRelease;

        public OpdPatient(String patientId, String patientName, String genderAge, String visitCode,
                          String workgroup, boolean blacklisted, String blacklistAutoRelease) {
            this.patientId = patientId;
            this.patientName = patientName;
            this.genderAge = genderAge;
            this.visitCode = visitCode;
            this.workgroup = workgroup;
            this.blacklisted = blacklisted;
            this.blacklistAutoRelease = blacklistAutoRelease;
        }
    }

    public static class OpdOrder {
        public String id;
        public String patientId;
        public String patientName;
        public String workgroup;
        public String items;
        public String groupCode;
        public String execOrg;
        public boolean paid;
        public boolean executed;
        public String status; // UNBOOKED | BOOKED
        public String appointmentCode;
        public String appointmentDate;
        public String appointmentTime;

        public OpdOrder(String id, String patientId, String patientName, String workgroup, String items,
                        String groupCode, String execOrg, boolean paid, boolean executed, String status,
                        String appointmentCode, String appointmentDate, String appointmentTime) {
            this.id = id;
            this.patientId = patientId;
            this.patientName = patientName;
            this.workgroup = workgroup;
            this.items = items;
            this.groupCode = groupCode;
            this.execOrg = execOrg;
            this.paid = paid;
            this.executed = executed;
            this.status = status;
            this.appointmentCode = appointmentCode;
            this.appointmentDate = appointmentDate;
            this.appointmentTime = appointmentTime;
        }
    }

    public static class IpdPatient {
        public String patientId;
        public String patientName;
        public String genderAge;
        public String bedNo;
        public String ward;
        public String doctor;
        public String diagnosis;
        public String admissionId;

        public IpdPatient(String patientId, String patientName, String genderAge, String bedNo,
                          String ward, String doctor, String diagnosis, String admissionId) {
            this.patientId = patientId;
            this.patientName = patientName;
            this.genderAge = genderAge;
            this.bedNo = bedNo;
            this.ward = ward;
            this.doctor = doctor;
            this.diagnosis = diagnosis;
            this.admissionId = admissionId;
        }
    }

    public static class IpdOrder {
        public String id;
        public String patientId;
        public String patientName;
        public String bedNo;
        public String ward;
        public String doctor;
        public String items;
        public String bodyPart;
        public String groupCode;
        public String execOrg;
        public String priority; // NORMAL | URGENT | BEDSIDE
        public String status;   // UNBOOKED | DOCTOR_BOOKED | NURSE_CONFIRMED
        public String appointmentCode;
        public String appointmentDate;
        public String appointmentTime;
        public String transport; // WALK | WHEELCHAIR | STRETCHER | BED
        public String clinicalNote;
        public boolean nurseConfirmed;
        public List<String> prepNotes;
        public String source;
        public boolean executed;
        public int minutesUntil;

        public IpdOrder(String id, String patientId, String patientName, String bedNo, String ward, String doctor,
                        String items, String bodyPart, String groupCode, String execOrg, String priority, String status,
                        String appointmentCode, String appointmentDate, String appointmentTime, String transport,
                        String clinicalNote, boolean nurseConfirmed, List<String> prepNotes, String source,
                        boolean executed, int minutesUntil) {
            this.id = id;
            this.patientId = patientId;
            this.patientName = patientName;
            this.bedNo = bedNo;
            this.ward = ward;
            this.doctor = doctor;
            this.items = items;
            this.bodyPart = bodyPart;
            this.groupCode = groupCode;
            this.execOrg = execOrg;
            this.priority = priority;
            this.status = status;
            this.appointmentCode = appointmentCode;
            this.appointmentDate = appointmentDate;
            this.appointmentTime = appointmentTime;
            this.transport = transport;
            this.clinicalNote = clinicalNote;
            this.nurseConfirmed = nurseConfirmed;
            this.prepNotes = new ArrayList<>(prepNotes);
            this.source = source;
            this.executed = executed;
            this.minutesUntil = minutesUntil;
        }
    }

    public static class TriageTicket {
        public String id;
        public String queueNo;
        public String patientName;
        public String patientType;
        public String item;
        public String groupCode;
        public String roomName;
        public String apptCode;
        public String apptSlot;
        public String checkinTime;
        public long arrivalSeq;
        public long queueRank;
        public String priority;
        public String status; // PENDING_CHECKIN | WAITING | IN_EXAM | PASSED | DONE

        public TriageTicket(String id, String queueNo, String patientName, String patientType, String item,
                            String groupCode, String roomName, String apptCode, String apptSlot,
                            String checkinTime, long arrivalSeq, String priority, String status) {
            this.id = id;
            this.queueNo = queueNo;
            this.patientName = patientName;
            this.patientType = patientType;
            this.item = item;
            this.groupCode = groupCode;
            this.roomName = roomName;
            this.apptCode = apptCode;
            this.apptSlot = apptSlot;
            this.checkinTime = checkinTime;
            this.arrivalSeq = arrivalSeq;
            this.priority = priority;
            this.status = status;
        }
    }

    public static class BlacklistRecord {
        public String patientId;
        public String patientName;
        public String genderAge;
        public int noShowCount;
        public String reason;
        public String addedAt;
        public String autoReleaseAt;
        public String status; // ACTIVE | RELEASED

        public BlacklistRecord(String patientId, String patientName, String genderAge, int noShowCount,
                               String reason, String addedAt, String autoReleaseAt, String status) {
            this.patientId = patientId;
            this.patientName = patientName;
            this.genderAge = genderAge;
            this.noShowCount = noShowCount;
            this.reason = reason;
            this.addedAt = addedAt;
            this.autoReleaseAt = autoReleaseAt;
            this.status = status;
        }
    }

    public static class CenterBookingRecord {
        public String apptCode;
        public String patientName;
        public String patientId;
        public String patientType;
        public String item;
        public String groupCode;
        public String apptSlot;

        public CenterBookingRecord(String apptCode, String patientName, String patientId, String patientType,
                                   String item, String groupCode, String apptSlot) {
            this.apptCode = apptCode;
            this.patientName = patientName;
            this.patientId = patientId;
            this.patientType = patientType;
            this.item = item;
            this.groupCode = groupCode;
            this.apptSlot = apptSlot;
        }
    }

    private final HospitalAppointmentProperties hospitalProps;
    private final MedtechScheduleStore schedule;
    private final EhrClient ehr;

    private final Map<String, OpdOrder> opdOrderState = new ConcurrentHashMap<>();
    private final Map<String, IpdOrder> ipdOrderState = new ConcurrentHashMap<>();
    private final List<TriageTicket> triageTickets = new ArrayList<>();
    private final List<BlacklistRecord> blacklistRecords = new ArrayList<>();
    private final List<CenterBookingRecord> centerBookings = new ArrayList<>();
    private final AtomicInteger seq = new AtomicInteger(90300);
    private final AtomicInteger triageSeq = new AtomicInteger(100);
    private final java.util.concurrent.atomic.AtomicLong arrivalCounter = new java.util.concurrent.atomic.AtomicLong(1);

    public MedtechAppointmentStore(HospitalAppointmentProperties hospitalProps,
                                   MedtechScheduleStore schedule,
                                   EhrClient ehr) {
        this.hospitalProps = hospitalProps;
        this.schedule = schedule;
        this.ehr = ehr;
    }

    public List<MedtechScheduleStore.Group> getGroups() { return schedule.listGroups(); }
    public List<String> getDates() { return schedule.upcomingDates(); }

    public List<MedtechScheduleStore.Slot> getSlots(String groupCode, String date) {
        String defaultGroup = schedule.listGroups().stream().findFirst().map(g -> g.groupCode).orElse("MT-SG-CT");
        String group = groupCode == null || groupCode.isBlank() ? defaultGroup : groupCode;
        LocalDate day = date == null || date.isBlank() ? LocalDate.now() : LocalDate.parse(date);
        schedule.findGroup(group).ifPresent(found -> schedule.ensureSchedule(found, day));
        return schedule.findSlots(group, day);
    }

    // ==================== 门诊医生端：实时读线上 EHR 挂号与医嘱 ====================
    public Map<String, Object> getOpdPatientContext(String patientId, String workgroup) {
        List<OpdPatient> patients = fetchOpdPatientsFromEhr();
        OpdPatient selected = null;
        if (patientId != null && !patientId.isBlank()) {
            selected = patients.stream().filter(p -> patientId.equals(p.patientId)).findFirst().orElse(null);
        }
        if (selected == null && !patients.isEmpty()) {
            selected = patients.get(0);
        }

        List<OpdOrder> orders = selected == null ? List.of() : fetchOpdOrdersFromEhr(selected, workgroup);
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("patient", selected);
        res.put("orders", orders);
        res.put("demoPatients", patients);
        return res;
    }

    private List<OpdPatient> fetchOpdPatientsFromEhr() {
        JsonNode data = ehr.get("/api/v1/registrations");
        JsonNode items = arrayNode(data);
        Map<String, OpdPatient> map = new LinkedHashMap<>();
        if (items != null) {
            for (JsonNode n : items) {
                String pid = firstText(n, "patientId", "patientCode");
                if (pid.isBlank()) continue;
                String name = firstText(n, "patientName", "name");
                String gender = firstText(n, "gender", "patientGender");
                String age = firstText(n, "age", "patientAge");
                String genderAge = (!gender.isBlank() || !age.isBlank())
                        ? (gender + (age.isBlank() ? "" : " · " + age + "岁")).trim()
                        : pid;
                String visitCode = firstText(n, "registrationNo", "visitCode", "visitNo");
                String dept = firstText(n, "departmentName", "workgroupName", "departmentCode");
                BlacklistRecord bl = activeBlacklist(pid);
                map.putIfAbsent(pid, new OpdPatient(
                        pid,
                        name.isBlank() ? pid : name,
                        genderAge,
                        visitCode,
                        dept,
                        bl != null,
                        bl != null ? bl.autoReleaseAt : ""
                ));
            }
        }
        return new ArrayList<>(map.values());
    }

    private List<OpdOrder> fetchOpdOrdersFromEhr(OpdPatient patient, String workgroup) {
        if (patient.visitCode == null || patient.visitCode.isBlank()) {
            return List.of();
        }
        JsonNode data = ehr.get("/api/v1/outpatient-orders?registrationNo=" + EhrClient.encode(patient.visitCode) + "&status=SIGNED");
        JsonNode items = arrayNode(data);
        List<OpdOrder> result = new ArrayList<>();
        String defaultGroup = schedule.listGroups().stream().findFirst().map(g -> g.groupCode).orElse("MT-SG-CT");
        String defaultOrg = schedule.listGroups().stream().findFirst().map(g -> g.execOrg).orElse("医技科室");

        if (items != null) {
            for (JsonNode n : items) {
                String orderType = firstText(n, "orderType", "category");
                if (!orderType.isBlank() && !orderType.toUpperCase().contains("EXAM") && !orderType.equals("03") && !orderType.equals("04")) {
                    // 仅保留检查检验类医嘱（若 EHR 未标注类型则放行）
                    if (orderType.toUpperCase().contains("DRUG") || orderType.equals("01") || orderType.equals("02")) {
                        continue;
                    }
                }
                String id = firstText(n, "id", "draftId", "orderId");
                if (id.isBlank()) continue;
                String itemText = firstText(n, "orderName", "itemName", "content");
                String wg = firstText(n, "orderingDepartment", "departmentName");
                if (wg.isBlank()) wg = patient.workgroup;
                if (workgroup != null && !workgroup.isBlank() && !workgroup.equals(wg)) {
                    continue;
                }
                OpdOrder existing = opdOrderState.get(id);
                if (existing != null) {
                    result.add(existing);
                } else {
                    OpdOrder created = new OpdOrder(
                            id,
                            patient.patientId,
                            patient.patientName,
                            wg,
                            itemText.isBlank() ? "检查医嘱" : itemText,
                            defaultGroup,
                            defaultOrg,
                            true,
                            false,
                            "UNBOOKED",
                            "",
                            "",
                            ""
                    );
                    opdOrderState.put(id, created);
                    result.add(created);
                }
            }
        }
        return result;
    }

    public synchronized OpdOrder bookOpdOrder(String orderId, String slotId) {
        OpdOrder order = opdOrderState.get(orderId);
        if (order == null) {
            throw new IllegalArgumentException("未找到检查医嘱：" + orderId);
        }
        if (activeBlacklist(order.patientId) != null) {
            throw new IllegalStateException("患者处于爽约黑名单中，诊间禁止新建预约");
        }
        if (!order.paid || order.executed) {
            throw new IllegalStateException("仅支持对已收费且未执行的检查医嘱进行预约");
        }
        if (!"UNBOOKED".equals(order.status)) {
            throw new IllegalStateException("该检查医嘱已预约，门诊医生端不支持重复预约或改约");
        }
        MedtechScheduleStore.Slot slot = schedule.findSlot(slotId)
                .orElseThrow(() -> new IllegalArgumentException("未找到时段：" + slotId));
        if (slot.isLocked()) {
            throw new IllegalStateException("该时段已被预约中心内部锁定，暂不对外开放");
        }
        if (slot.getRemain() <= 0) {
            throw new IllegalStateException("所选时段号源已满");
        }
        if (!schedule.reserve(slotId, "opd-doctor")) {
            throw new IllegalStateException("所选时段已停用或已锁定");
        }
        order.status = "BOOKED";
        order.groupCode = slot.groupCode;
        order.appointmentCode = "APPT-" + seq.incrementAndGet();
        order.appointmentDate = slot.date;
        order.appointmentTime = slot.getTime();
        String roomName = schedule.findGroup(slot.groupCode).map(g -> g.groupName).orElse(order.execOrg);
        triageTickets.add(new TriageTicket(
                "TRG-" + triageSeq.incrementAndGet(),
                "—",
                order.patientName,
                "门诊",
                order.items,
                slot.groupCode,
                roomName,
                order.appointmentCode,
                slot.date + " " + slot.getTime(),
                "",
                0L,
                "NORMAL",
                "PENDING_CHECKIN"
        ));
        return order;
    }

    // ==================== 住院医生端：实时读线上 EHR 在院患者与医嘱 ====================
    public Map<String, Object> getIpdPatientContext(String patientId) {
        List<IpdPatient> patients = fetchIpdPatientsFromEhr();
        IpdPatient selected = null;
        if (patientId != null && !patientId.isBlank()) {
            selected = patients.stream().filter(p -> patientId.equals(p.patientId)).findFirst().orElse(null);
        }
        if (selected == null && !patients.isEmpty()) {
            selected = patients.get(0);
        }
        List<IpdOrder> orders = selected == null ? List.of() : fetchIpdOrdersFromEhr(selected);
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("patient", selected);
        res.put("orders", orders);
        res.put("demoPatients", patients);
        return res;
    }

    private List<IpdPatient> fetchIpdPatientsFromEhr() {
        JsonNode data = ehr.get("/api/v1/admissions/overview?status=ADMITTED");
        JsonNode items = arrayNode(data);
        List<IpdPatient> list = new ArrayList<>();
        if (items != null) {
            for (JsonNode n : items) {
                String admissionId = firstText(n, "id", "admissionId");
                String pid = firstText(n, "patientId", "inpatientNumber");
                if (pid.isBlank()) continue;
                String name = firstText(n, "patientName");
                String genderAge = firstText(n, "genderAge");
                if (genderAge.isBlank()) genderAge = firstText(n, "inpatientNumber", pid);
                String ward = firstText(n, "wardName", "departmentName", "wardCode");
                String bed = firstText(n, "bedCode", "bedNo");
                String bedLabel = (ward + " " + bed).trim();
                String doctor = firstText(n, "attendingDoctorName", "doctorName", "createdBy");
                String diag = firstText(n, "diagnosisName", "admissionDiagnosis", "reason");
                list.add(new IpdPatient(pid, name, genderAge, bedLabel, ward, doctor, diag, admissionId));
            }
        }
        return list;
    }

    private List<IpdOrder> fetchIpdOrdersFromEhr(IpdPatient patient) {
        if (patient.admissionId == null || patient.admissionId.isBlank()) {
            return List.of();
        }
        JsonNode data = ehr.get("/api/v1/orders?admissionId=" + EhrClient.encode(patient.admissionId));
        return mergeIpdOrders(data, Map.of(patient.admissionId, patient));
    }

    private List<IpdOrder> mergeIpdOrders(JsonNode data, Map<String, IpdPatient> patientByAdmission) {
        JsonNode items = arrayNode(data);
        List<IpdOrder> list = new ArrayList<>();
        String defaultGroup = schedule.listGroups().stream().findFirst().map(g -> g.groupCode).orElse("MT-SG-CT");
        String defaultOrg = schedule.listGroups().stream().findFirst().map(g -> g.execOrg).orElse("医技科室");

        if (items != null) {
            for (JsonNode n : items) {
                String id = firstText(n, "id");
                if (id.isBlank()) continue;
                String admissionId = firstText(n, "admissionId");
                IpdPatient p = patientByAdmission.get(admissionId);
                String pid = firstText(n, "patientId", p != null ? p.patientId : "");
                String pname = firstText(n, "patientName", p != null ? p.patientName : "");
                String ward = p != null ? p.ward : firstText(n, "orderingDepartment");
                String bedNo = p != null ? p.bedNo : ward;
                String doctor = p != null ? p.doctor : firstText(n, "createdBy");
                String orderName = firstText(n, "orderName", "content");
                String execStatus = firstText(n, "executionStatus");
                boolean executed = "EXECUTED".equalsIgnoreCase(execStatus) || "COMPLETED".equalsIgnoreCase(execStatus);
                if (executed) continue;

                IpdOrder existing = ipdOrderState.get(id);
                if (existing != null) {
                    list.add(existing);
                } else {
                    IpdOrder created = new IpdOrder(
                            id,
                            pid,
                            pname,
                            bedNo,
                            ward,
                            doctor,
                            orderName.isBlank() ? "检查医嘱" : orderName,
                            "-",
                            defaultGroup,
                            defaultOrg,
                            "NORMAL",
                            "UNBOOKED",
                            "",
                            "",
                            "",
                            "WHEELCHAIR",
                            firstText(n, "content"),
                            false,
                            List.of(),
                            "",
                            false,
                            1020
                    );
                    ipdOrderState.put(id, created);
                    list.add(created);
                }
            }
        }
        return list;
    }

    public synchronized IpdOrder bookIpdOrder(String orderId, String slotId, String priority, String transport, String clinicalNote) {
        IpdOrder order = findIpdOrder(orderId);
        if (!"UNBOOKED".equals(order.status)) {
            throw new IllegalStateException("该医嘱已存在预约记录");
        }
        MedtechScheduleStore.Slot slot = schedule.findSlot(slotId)
                .orElseThrow(() -> new IllegalArgumentException("未找到时段：" + slotId));
        if (slot.isLocked()) {
            throw new IllegalStateException("该时段已被预约中心内部锁定，暂不对外开放");
        }
        if (slot.getRemain() <= 0) {
            throw new IllegalStateException("所选时段号源已满");
        }
        if (!schedule.reserve(slotId, "ipd-doctor")) {
            throw new IllegalStateException("所选时段已停用或已锁定");
        }
        order.status = "DOCTOR_BOOKED";
        order.groupCode = slot.groupCode;
        if (priority != null && !priority.isBlank()) order.priority = priority;
        if (transport != null && !transport.isBlank()) order.transport = transport;
        if (clinicalNote != null) order.clinicalNote = clinicalNote;
        order.appointmentCode = "APPT-" + seq.incrementAndGet();
        order.appointmentDate = slot.date;
        order.appointmentTime = slot.getTime();
        order.nurseConfirmed = false;
        order.source = "住院医生";
        order.minutesUntil = 1020;
        String roomName = schedule.findGroup(slot.groupCode).map(g -> g.groupName).orElse(order.execOrg);
        triageTickets.add(new TriageTicket(
                "TRG-" + triageSeq.incrementAndGet(),
                "—",
                order.patientName,
                "住院（" + order.bedNo + "）",
                order.items,
                slot.groupCode,
                roomName,
                order.appointmentCode,
                slot.date + " " + slot.getTime(),
                "",
                0L,
                "URGENT".equals(order.priority) ? "URGENT" : "NORMAL",
                "PENDING_CHECKIN"
        ));
        return order;
    }

    public synchronized IpdOrder cancelIpdOrder(String orderId, boolean checkLeadTime) {
        IpdOrder order = findIpdOrder(orderId);
        if ("UNBOOKED".equals(order.status)) {
            throw new IllegalStateException("该医嘱尚未预约");
        }
        if (checkLeadTime && order.minutesUntil < hospitalProps.getNurseModifyLeadMinutes()) {
            throw new IllegalStateException("距预约开始不足 " + hospitalProps.getNurseModifyLeadMinutes() + " 分钟，系统已锁定禁止取消");
        }
        String oldApptCode = order.appointmentCode;
        schedule.findByWindow(order.groupCode, order.appointmentDate, order.appointmentTime)
                .ifPresent(slot -> schedule.release(slot.slotCode));
        triageTickets.removeIf(t -> oldApptCode != null && !oldApptCode.isBlank() && oldApptCode.equals(t.apptCode));
        order.status = "UNBOOKED";
        order.appointmentCode = "";
        order.appointmentDate = "";
        order.appointmentTime = "";
        order.nurseConfirmed = false;
        order.source = "";
        return order;
    }

    // ==================== 护士工作组修改端 ====================
    public Map<String, Object> getNurseWorkgroupOrders(String workgroup) {
        List<IpdPatient> patients = fetchIpdPatientsFromEhr();
        Map<String, IpdPatient> byAdmission = patients.stream()
                .filter(p -> p.admissionId != null && !p.admissionId.isBlank())
                .collect(Collectors.toMap(p -> p.admissionId, p -> p, (a, b) -> a));

        if (!byAdmission.isEmpty()) {
            String ids = byAdmission.keySet().stream().limit(50).map(EhrClient::encode).collect(Collectors.joining(","));
            JsonNode ordersNode = ehr.get("/api/v1/orders?admissionIds=" + ids);
            mergeIpdOrders(ordersNode, byAdmission);
        }

        Set<String> wards = new LinkedHashSet<>();
        for (IpdPatient p : patients) {
            if (p.ward != null && !p.ward.isBlank()) wards.add(p.ward);
        }

        int leadMinutes = hospitalProps.getNurseModifyLeadMinutes();
        List<Map<String, Object>> items = ipdOrderState.values().stream()
                .filter(o -> !"UNBOOKED".equals(o.status) && !o.executed)
                .filter(o -> workgroup == null || workgroup.isBlank() || "ALL".equals(workgroup) || workgroup.equals(o.ward))
                .map(o -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("order", o);
                    m.put("locked", o.minutesUntil < leadMinutes);
                    return m;
                })
                .toList();

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("leadMinutes", leadMinutes);
        res.put("items", items);
        res.put("workgroups", new ArrayList<>(wards));
        return res;
    }

    public int updateLeadMinutes(int minutes) {
        if (minutes < 0 || minutes > 1440) {
            throw new IllegalArgumentException("提前修改时长需在 0~1440 分钟之间");
        }
        hospitalProps.setNurseModifyLeadMinutes(minutes);
        return minutes;
    }

    public synchronized IpdOrder confirmNursePrep(String orderId, List<String> prepNotes) {
        IpdOrder order = findIpdOrder(orderId);
        if ("UNBOOKED".equals(order.status)) {
            throw new IllegalStateException("护士端不对未预约医嘱做操作");
        }
        order.status = "NURSE_CONFIRMED";
        order.nurseConfirmed = true;
        order.prepNotes = prepNotes == null ? List.of() : new ArrayList<>(prepNotes);
        return order;
    }

    public synchronized IpdOrder rescheduleByNurse(String orderId, String newSlotId, String transport, String reason) {
        IpdOrder order = findIpdOrder(orderId);
        if ("UNBOOKED".equals(order.status) || order.executed) {
            throw new IllegalStateException("护士端仅支持修改已预约且未执行的医嘱");
        }
        int leadMinutes = hospitalProps.getNurseModifyLeadMinutes();
        if (order.minutesUntil < leadMinutes) {
            throw new IllegalStateException("距预约开始仅剩 " + order.minutesUntil + " 分钟，小于医院设定的最小提前修改时长（" + leadMinutes + " 分钟），禁止修改");
        }
        if (reason == null || reason.isBlank()) {
            throw new IllegalArgumentException("改约必须填写改约原因");
        }
        MedtechScheduleStore.Slot newSlot = schedule.findSlot(newSlotId)
                .orElseThrow(() -> new IllegalArgumentException("未找到目标时段：" + newSlotId));
        if (newSlot.getRemain() <= 0) {
            throw new IllegalStateException("目标时段号源已满");
        }
        if (!schedule.reserve(newSlotId, "nurse")) {
            throw new IllegalStateException("目标时段已停用或已锁定");
        }
        String oldApptCode = order.appointmentCode;
        schedule.findByWindow(order.groupCode, order.appointmentDate, order.appointmentTime)
                .ifPresent(slot -> schedule.release(slot.slotCode));
        order.groupCode = newSlot.groupCode;
        order.appointmentDate = newSlot.date;
        order.appointmentTime = newSlot.getTime();
        order.appointmentCode = "APPT-" + seq.incrementAndGet();
        if (transport != null && !transport.isBlank()) order.transport = transport;
        order.status = "NURSE_CONFIRMED";
        order.nurseConfirmed = true;
        order.source = "护士站(改约)";
        order.minutesUntil = 1020;
        String newRoomName = schedule.findGroup(newSlot.groupCode).map(g -> g.groupName).orElse(order.execOrg);
        for (TriageTicket t : triageTickets) {
            if (oldApptCode != null && !oldApptCode.isBlank() && oldApptCode.equals(t.apptCode)) {
                t.apptCode = order.appointmentCode;
                t.groupCode = newSlot.groupCode;
                t.roomName = newRoomName;
                t.apptSlot = newSlot.date + " " + newSlot.getTime();
            }
        }
        return order;
    }

    public List<OpdOrder> getAllBookedOpdOrders() {
        return opdOrderState.values().stream().filter(o -> "BOOKED".equals(o.status)).toList();
    }

    public List<IpdOrder> getAllBookedIpdOrders() {
        return ipdOrderState.values().stream().filter(o -> !"UNBOOKED".equals(o.status) && !o.executed).toList();
    }

    // ==================== 二次分诊 ====================
    public List<TriageTicket> getTriageTickets(String execOrg, String groupCode) {
        Set<String> orgGroups = (execOrg == null || execOrg.isBlank())
                ? Set.of()
                : schedule.listGroups().stream()
                .filter(g -> execOrg.equals(g.execOrg))
                .map(g -> g.groupCode)
                .collect(Collectors.toSet());
        return triageTickets.stream()
                .filter(t -> execOrg == null || execOrg.isBlank() || orgGroups.contains(t.groupCode))
                .filter(t -> groupCode == null || groupCode.isBlank() || t.groupCode.equals(groupCode))
                .sorted(Comparator
                        .comparingLong((TriageTicket t) -> "WAITING".equals(t.status) && t.queueRank > 0 ? t.queueRank : Long.MAX_VALUE)
                        .thenComparing(t -> t.apptSlot == null ? "" : t.apptSlot)
                        .thenComparingInt(t -> t.arrivalSeq > 0 ? 0 : 1)
                        .thenComparingLong(t -> t.arrivalSeq)
                        .thenComparing(t -> t.apptCode == null ? "" : t.apptCode))
                .toList();
    }

    public synchronized TriageTicket checkInTriage(String ticketId) {
        TriageTicket t = findTicket(ticketId);
        String[] parts = t.groupCode.split("-");
        String prefix = parts[parts.length - 1];
        t.queueNo = prefix + "-" + String.format("%03d", triageSeq.incrementAndGet());
        t.checkinTime = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"));
        t.arrivalSeq = arrivalCounter.incrementAndGet();
        t.queueRank = 0;
        t.status = "WAITING";
        return t;
    }

    public synchronized List<TriageTicket> moveTriage(String ticketId, String direction) {
        TriageTicket target = findTicket(ticketId);
        String execOrg = schedule.findGroup(target.groupCode).map(g -> g.execOrg).orElse("");
        List<TriageTicket> waiting = new ArrayList<>(getTriageTickets(execOrg, null).stream()
                .filter(t -> "WAITING".equals(t.status))
                .toList());
        int idx = -1;
        for (int i = 0; i < waiting.size(); i++) {
            if (waiting.get(i).id.equals(ticketId)) {
                idx = i;
                break;
            }
        }
        if (idx >= 0) {
            if ("UP".equalsIgnoreCase(direction) && idx > 0) {
                Collections.swap(waiting, idx, idx - 1);
            } else if ("DOWN".equalsIgnoreCase(direction) && idx < waiting.size() - 1) {
                Collections.swap(waiting, idx, idx + 1);
            } else if ("TOP".equalsIgnoreCase(direction) && idx > 0) {
                TriageTicket moved = waiting.remove(idx);
                waiting.add(0, moved);
            }
            for (int i = 0; i < waiting.size(); i++) {
                waiting.get(i).queueRank = i + 1L;
            }
        }
        return getTriageTickets(execOrg, null);
    }

    public synchronized TriageTicket callTriage(String ticketId) {
        TriageTicket target = findTicket(ticketId);
        triageTickets.stream()
                .filter(x -> x.groupCode.equals(target.groupCode) && "IN_EXAM".equals(x.status))
                .forEach(x -> x.status = "DONE");
        target.status = "IN_EXAM";
        return target;
    }

    public synchronized TriageTicket passTriage(String ticketId) {
        TriageTicket t = findTicket(ticketId);
        t.status = "PASSED";
        return t;
    }

    public synchronized TriageTicket recallTriage(String ticketId) {
        TriageTicket t = findTicket(ticketId);
        t.status = "WAITING";
        return t;
    }

    public synchronized TriageTicket toggleUrgentTriage(String ticketId) {
        TriageTicket t = findTicket(ticketId);
        t.priority = "URGENT".equals(t.priority) ? "NORMAL" : "URGENT";
        return t;
    }

    public synchronized TriageTicket finishTriage(String ticketId) {
        TriageTicket t = findTicket(ticketId);
        t.status = "DONE";
        return t;
    }

    // ==================== 患者黑名单 ====================
    public Map<String, Object> getBlacklistOverview() {
        List<OpdPatient> patients = fetchOpdPatientsFromEhr();
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("records", new ArrayList<>(blacklistRecords));
        res.put("patients", patients);
        return res;
    }

    public synchronized BlacklistRecord addBlacklist(String patientId, String reason, String autoReleaseAt) {
        if (patientId == null || patientId.isBlank()) {
            throw new IllegalArgumentException("请选择或输入患者号");
        }
        List<OpdPatient> patients = fetchOpdPatientsFromEhr();
        OpdPatient p = patients.stream().filter(x -> x.patientId.equals(patientId.trim())).findFirst()
                .orElse(new OpdPatient(patientId.trim(), patientId.trim(), "-", "", "", true, ""));
        String release = (autoReleaseAt == null || autoReleaseAt.isBlank())
                ? LocalDate.now().plusDays(14) + " 10:00"
                : autoReleaseAt.trim();
        String why = (reason == null || reason.isBlank()) ? "爽约达到医院限制阈值" : reason.trim();

        blacklistRecords.removeIf(r -> r.patientId.equals(p.patientId) && "ACTIVE".equals(r.status));
        BlacklistRecord rec = new BlacklistRecord(
                p.patientId, p.patientName, p.genderAge, 3, why,
                LocalDate.now() + " " + LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm")),
                release, "ACTIVE"
        );
        blacklistRecords.add(0, rec);
        return rec;
    }

    public synchronized BlacklistRecord releaseBlacklist(String patientId) {
        BlacklistRecord active = blacklistRecords.stream()
                .filter(r -> r.patientId.equals(patientId) && "ACTIVE".equals(r.status))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未找到生效中的黑名单记录：" + patientId));
        active.status = "RELEASED";
        return active;
    }

    private BlacklistRecord activeBlacklist(String patientId) {
        return blacklistRecords.stream()
                .filter(r -> r.patientId.equals(patientId) && "ACTIVE".equals(r.status))
                .findFirst()
                .orElse(null);
    }

    // ==================== 预约中心锁号与插队登记 ====================
    public MedtechScheduleStore.Slot lockSlotForCenter(String slotCode) {
        schedule.requireSlot(slotCode);
        schedule.lockSlot(slotCode, "APPOINTMENT_CENTER");
        return schedule.requireSlot(slotCode);
    }

    public MedtechScheduleStore.Slot unlockSlotForCenter(String slotCode) {
        schedule.requireSlot(slotCode);
        schedule.unlockSlot(slotCode);
        return schedule.requireSlot(slotCode);
    }

    public List<CenterBookingRecord> getCenterBookings() {
        return new ArrayList<>(centerBookings);
    }

    public synchronized CenterBookingRecord bookFromCenter(String patientName, String patientId,
                                                            String patientType, String item, String slotId) {
        if (patientName == null || patientName.isBlank()) {
            throw new IllegalArgumentException("请填写患者姓名");
        }
        if (slotId == null || slotId.isBlank()) {
            throw new IllegalArgumentException("请选择目标预约时段");
        }
        MedtechScheduleStore.Slot slot = schedule.findSlot(slotId)
                .orElseThrow(() -> new IllegalArgumentException("未找到时段：" + slotId));
        if (slot.getRemain() <= 0) {
            throw new IllegalStateException("所选时段号源已满");
        }
        if (!schedule.reserve(slotId, "APPOINTMENT_CENTER")) {
            throw new IllegalStateException("该时段已被其他渠道锁定或停用，无法插入");
        }
        String apptCode = "APPT-" + seq.incrementAndGet();
        String source = (patientType == null || patientType.isBlank()) ? "门诊" : patientType.trim();
        String itemName = (item == null || item.isBlank()) ? "待开检查（中心预占）" : item.trim();
        String slotText = slot.date + " " + slot.getTime();
        CenterBookingRecord record = new CenterBookingRecord(
                apptCode, patientName.trim(), patientId == null ? "" : patientId.trim(),
                source, itemName, slot.groupCode, slotText
        );
        centerBookings.add(0, record);

        String roomName = schedule.findGroup(slot.groupCode).map(g -> g.groupName).orElse("预约中心预占");
        triageTickets.add(new TriageTicket(
                "TRG-" + triageSeq.incrementAndGet(),
                "—",
                record.patientName,
                source,
                itemName,
                slot.groupCode,
                roomName,
                apptCode,
                slotText,
                "",
                0L,
                "NORMAL",
                "PENDING_CHECKIN"
        ));
        return record;
    }

    private IpdOrder findIpdOrder(String orderId) {
        IpdOrder found = ipdOrderState.get(orderId);
        if (found == null) {
            throw new IllegalArgumentException("未找到住院检查医嘱：" + orderId);
        }
        return found;
    }

    private TriageTicket findTicket(String ticketId) {
        return triageTickets.stream().filter(t -> t.id.equals(ticketId)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未找到分诊记录：" + ticketId));
    }

    private static JsonNode arrayNode(JsonNode data) {
        if (data == null || data.isNull()) return null;
        if (data.isArray()) return data;
        if (data.has("items") && data.get("items").isArray()) return data.get("items");
        return null;
    }

    private static String firstText(JsonNode n, String... fields) {
        if (n == null) return "";
        for (String f : fields) {
            if (n.hasNonNull(f)) {
                String v = n.get(f).asText();
                if (!v.isBlank()) return v;
            }
        }
        return "";
    }
}
