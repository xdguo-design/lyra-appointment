package com.company.appointment.bed;

import com.company.appointment.common.ApiResult;
import com.company.appointment.ehr.EhrClient;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * 住院床位预约控制器：全部数据实时通过线上 EHR 平台接口获取与提交，无本地 Mock 数据。
 */
@RestController
@RequestMapping("/api/v1/bed-reservations")
@CrossOrigin(origins = "*")
public class BedReservationController {

    private final EhrClient ehr;

    public BedReservationController(EhrClient ehr) {
        this.ehr = ehr;
    }

    public static class BedRequest {
        public String id;
        public String patientId;
        public String patientName;
        public String genderAge;
        public String certNo;
        public String targetWard;
        public String targetWardCode;
        public String doctor;
        public String expectedDate;
        public String urgency;
        public String bedPref;
        public String status; // PENDING | RESERVED | WAITLIST
        public String reservedBedNo;
        public String reserveNo;

        public BedRequest(String id, String patientId, String patientName, String genderAge, String certNo,
                          String targetWard, String targetWardCode, String doctor, String expectedDate,
                          String urgency, String bedPref, String status, String reservedBedNo, String reserveNo) {
            this.id = id;
            this.patientId = patientId;
            this.patientName = patientName;
            this.genderAge = genderAge;
            this.certNo = certNo;
            this.targetWard = targetWard;
            this.targetWardCode = targetWardCode;
            this.doctor = doctor;
            this.expectedDate = expectedDate;
            this.urgency = urgency;
            this.bedPref = bedPref;
            this.status = status;
            this.reservedBedNo = reservedBedNo;
            this.reserveNo = reserveNo;
        }
    }

    public static class WardBed {
        public String id;
        public String ward;
        public String wardCode;
        public String bedNo;
        public String room;
        public String status; // AVAILABLE | RESERVED | OCCUPIED | BLOCKED
        public String note;

        public WardBed(String id, String ward, String wardCode, String bedNo, String room, String status, String note) {
            this.id = id;
            this.ward = ward;
            this.wardCode = wardCode;
            this.bedNo = bedNo;
            this.room = room;
            this.status = status;
            this.note = note;
        }
    }

    public List<BedRequest> getAllRequests() {
        try {
            if (ehr.currentToken() == null) return List.of();
            return loadRequestsFromEhr();
        } catch (Exception e) {
            return List.of();
        }
    }

    @GetMapping("/overview")
    public ApiResult<Map<String, Object>> overview(@RequestParam(required = false, defaultValue = "ALL") String ward) {
        List<BedRequest> allReqs = loadRequestsFromEhr();
        List<WardBed> allBeds = loadBedsFromEhr();

        Set<String> wards = new LinkedHashSet<>();
        for (WardBed b : allBeds) {
            if (!b.ward.isBlank()) wards.add(b.ward);
        }
        for (BedRequest r : allReqs) {
            if (!r.targetWard.isBlank()) wards.add(r.targetWard);
        }

        String effectiveWard = (ward == null || ward.isBlank()) ? "ALL" : ward.trim();
        List<BedRequest> filteredReqs = "ALL".equals(effectiveWard)
                ? allReqs
                : allReqs.stream().filter(r -> effectiveWard.equals(r.targetWard) || effectiveWard.equals(r.targetWardCode)).toList();

        List<WardBed> filteredBeds = "ALL".equals(effectiveWard)
                ? allBeds
                : allBeds.stream().filter(b -> effectiveWard.equals(b.ward) || effectiveWard.equals(b.wardCode)).toList();

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("requests", filteredReqs);
        res.put("beds", filteredBeds);
        res.put("wards", new ArrayList<>(wards));
        res.put("ward", effectiveWard);
        return ApiResult.ok(res);
    }

    public record ReserveRequest(String reqId, String bedId) {}

    @PostMapping("/reserve")
    public ResponseEntity<ApiResult<BedRequest>> reserve(@RequestBody ReserveRequest body) {
        List<BedRequest> reqs = loadRequestsFromEhr();
        BedRequest req = reqs.stream().filter(r -> r.id.equals(body.reqId())).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未找到对应入院申请"));
        List<WardBed> beds = loadBedsFromEhr();
        WardBed bed = beds.stream().filter(b -> b.id.equals(body.bedId())).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未找到对应床位"));
        if (!"AVAILABLE".equals(bed.status)) {
            return ResponseEntity.badRequest().body(ApiResult.fail("BED_UNAVAILABLE", "所选床位当前不可预留"));
        }

        JsonNode created = ehr.post("/api/v1/bed-reservations", Map.of(
                "applicationId", req.id,
                "patientId", req.patientId,
                "wardCode", bed.wardCode,
                "bedCode", bed.bedNo
        ));

        req.status = "RESERVED";
        req.reservedBedNo = text(created, "bedCode", bed.bedNo);
        req.reserveNo = text(created, "id", "");
        return ResponseEntity.ok(ApiResult.ok(req));
    }

    @PostMapping("/{reqId}/release")
    public ApiResult<BedRequest> release(@PathVariable String reqId) {
        List<BedRequest> reqs = loadRequestsFromEhr();
        BedRequest req = reqs.stream().filter(r -> r.id.equals(reqId)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未找到对应入院申请"));
        if (req.reserveNo != null && !req.reserveNo.isBlank()) {
            ehr.post("/api/v1/bed-reservations/" + EhrClient.encode(req.reserveNo) + "/cancel", null);
        }
        req.status = "PENDING";
        req.reservedBedNo = "";
        req.reserveNo = "";
        return ApiResult.ok(req);
    }

    @PostMapping("/{reqId}/waitlist")
    public ApiResult<BedRequest> waitlist(@PathVariable String reqId) {
        throw new IllegalStateException("请直接在线上 EHR 床位队列中操作候床，或选择空床进行预留");
    }

    private List<BedRequest> loadRequestsFromEhr() {
        JsonNode pendingApps = ehr.getOptional("/api/v1/bed-reservations/pending-applications");
        if (pendingApps == null) {
            pendingApps = ehr.get("/api/v1/admission-applications");
        }
        JsonNode activeRes = ehr.getOptional("/api/v1/bed-reservations");

        Map<String, JsonNode> reservationByAppId = new HashMap<>();
        if (activeRes != null && activeRes.isArray()) {
            for (JsonNode r : activeRes) {
                String st = text(r, "status", "");
                if ("ACTIVE".equalsIgnoreCase(st) || "RESERVED".equalsIgnoreCase(st)) {
                    reservationByAppId.put(text(r, "applicationId", ""), r);
                }
            }
        }

        List<BedRequest> list = new ArrayList<>();
        if (pendingApps != null && pendingApps.isArray()) {
            for (JsonNode app : pendingApps) {
                String appStatus = text(app, "status", "");
                if ("CANCELLED".equalsIgnoreCase(appStatus) || "ADMITTED".equalsIgnoreCase(appStatus)) {
                    continue;
                }
                String id = text(app, "id", "");
                String patientId = text(app, "patientId", "");
                String patientName = text(app, "patientName", "");
                String deptName = text(app, "departmentName", "");
                String deptCode = text(app, "departmentCode", "");
                String admissionType = text(app, "admissionType", "ELECTIVE");
                String diagnosis = text(app, "diagnosisName", "");
                String plannedAt = text(app, "plannedAdmissionAt", "");
                if (plannedAt.length() >= 10) plannedAt = plannedAt.substring(0, 10);

                JsonNode res = reservationByAppId.get(id);
                String status = res != null ? "RESERVED" : "PENDING";
                String reservedBedNo = res != null ? text(res, "bedCode", "") : "";
                String reserveNo = res != null ? text(res, "id", "") : "";

                list.add(new BedRequest(
                        id,
                        patientId,
                        patientName,
                        patientId,
                        text(app, "sourceOrderDraftId", id),
                        deptName.isBlank() ? deptCode : deptName,
                        deptCode,
                        text(app, "createdBy", ""),
                        plannedAt.isBlank() ? "-" : plannedAt,
                        admissionType,
                        diagnosis.isBlank() ? text(app, "reason", "入院申请") : diagnosis,
                        status,
                        reservedBedNo,
                        reserveNo
                ));
            }
        }
        return list;
    }

    private List<WardBed> loadBedsFromEhr() {
        JsonNode bedsNode = ehr.get("/api/v1/beds");
        List<WardBed> list = new ArrayList<>();
        if (bedsNode != null && bedsNode.isArray()) {
            for (JsonNode b : bedsNode) {
                String wardCode = text(b, "wardCode", "");
                String wardName = text(b, "wardName", wardCode);
                String bedCode = text(b, "bedCode", "");
                String rawStatus = text(b, "status", "AVAILABLE");
                String status = switch (rawStatus.toUpperCase()) {
                    case "VACANT", "AVAILABLE", "FREE" -> "AVAILABLE";
                    case "RESERVED" -> "RESERVED";
                    case "BLOCKED" -> "BLOCKED";
                    default -> "OCCUPIED";
                };
                String patientName = text(b, "patientName", "");
                String blockReason = text(b, "blockReason", "");
                String note = !patientName.isBlank()
                        ? "在院患者：" + patientName
                        : (!blockReason.isBlank() ? blockReason : ("AVAILABLE".equals(status) ? "空床可约" : rawStatus));
                list.add(new WardBed(
                        wardCode + "::" + bedCode,
                        wardName,
                        wardCode,
                        bedCode,
                        wardName,
                        status,
                        note
                ));
            }
        }
        return list;
    }

    private static String text(JsonNode n, String field, String fallback) {
        return n != null && n.hasNonNull(field) ? n.get(field).asText() : fallback;
    }
}
