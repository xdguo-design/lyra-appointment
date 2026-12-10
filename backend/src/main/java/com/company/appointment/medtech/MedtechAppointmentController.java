package com.company.appointment.medtech;

import com.company.appointment.common.ApiResult;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/medtech")
@CrossOrigin(origins = "*")
public class MedtechAppointmentController {

    private final MedtechAppointmentStore store;

    public MedtechAppointmentController(MedtechAppointmentStore store) {
        this.store = store;
    }

    @GetMapping("/groups")
    public ApiResult<List<MedtechScheduleStore.Group>> groups() {
        return ApiResult.ok(store.getGroups());
    }

    @GetMapping("/dates")
    public ApiResult<List<String>> dates() {
        return ApiResult.ok(store.getDates());
    }

    @GetMapping("/slots")
    public ApiResult<List<MedtechScheduleStore.Slot>> slots(
        @RequestParam(required = false) String groupCode,
        @RequestParam(required = false) String date
    ) {
        return ApiResult.ok(store.getSlots(groupCode, date));
    }

    @GetMapping("/opd/patient-orders")
    public ApiResult<Map<String, Object>> opdPatientOrders(
        @RequestParam(required = false, defaultValue = "") String patientId,
        @RequestParam(required = false) String workgroup
    ) {
        return ApiResult.ok(store.getOpdPatientContext(patientId, workgroup));
    }

    public record OpdBookRequest(String orderId, String slotId) {}

    @PostMapping("/opd/book")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.OpdOrder>> bookOpd(@RequestBody OpdBookRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.bookOpdOrder(req.orderId(), req.slotId())));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("OPD_BOOK_ERROR", e.getMessage()));
        }
    }

    @GetMapping("/ipd/patient-orders")
    public ApiResult<Map<String, Object>> ipdPatientOrders(@RequestParam(required = false, defaultValue = "") String patientId) {
        return ApiResult.ok(store.getIpdPatientContext(patientId));
    }

    public record IpdBookRequest(String orderId, String slotId, String priority, String transport, String clinicalNote) {}

    @PostMapping("/ipd/book")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.IpdOrder>> bookIpd(@RequestBody IpdBookRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(
                store.bookIpdOrder(req.orderId(), req.slotId(), req.priority(), req.transport(), req.clinicalNote())
            ));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("IPD_BOOK_ERROR", e.getMessage()));
        }
    }

    public record OrderIdRequest(String orderId) {}

    @PostMapping("/ipd/cancel")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.IpdOrder>> cancelIpd(@RequestBody OrderIdRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.cancelIpdOrder(req.orderId(), false)));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("IPD_CANCEL_ERROR", e.getMessage()));
        }
    }

    @GetMapping("/nurse/booked-orders")
    public ApiResult<Map<String, Object>> nurseBookedOrders(@RequestParam(required = false, defaultValue = "ALL") String workgroup) {
        return ApiResult.ok(store.getNurseWorkgroupOrders(workgroup));
    }

    public record LeadMinutesRequest(int leadMinutes) {}

    @PutMapping("/nurse/lead-minutes")
    public ResponseEntity<ApiResult<Integer>> updateLeadMinutes(@RequestBody LeadMinutesRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.updateLeadMinutes(req.leadMinutes())));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("INVALID_PARAM", e.getMessage()));
        }
    }

    public record PrepRequest(String orderId, List<String> prepNotes) {}

    @PostMapping("/nurse/confirm-prep")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.IpdOrder>> confirmPrep(@RequestBody PrepRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.confirmNursePrep(req.orderId(), req.prepNotes())));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("NURSE_PREP_ERROR", e.getMessage()));
        }
    }

    public record RescheduleRequest(String orderId, String newSlotId, String transport, String reason) {}

    @PostMapping("/nurse/reschedule")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.IpdOrder>> rescheduleByNurse(@RequestBody RescheduleRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(
                store.rescheduleByNurse(req.orderId(), req.newSlotId(), req.transport(), req.reason())
            ));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("LEAD_TIME_LOCKED", e.getMessage()));
        }
    }

    @PostMapping("/nurse/cancel")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.IpdOrder>> cancelByNurse(@RequestBody OrderIdRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.cancelIpdOrder(req.orderId(), true)));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("LEAD_TIME_LOCKED", e.getMessage()));
        }
    }

    @GetMapping("/blacklist")
    public ApiResult<Map<String, Object>> blacklist() {
        return ApiResult.ok(store.getBlacklistOverview());
    }

    public record BlacklistRequest(String patientId, String reason, String autoReleaseAt) {}

    @PostMapping("/blacklist")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.BlacklistRecord>> addBlacklist(@RequestBody BlacklistRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.addBlacklist(req.patientId(), req.reason(), req.autoReleaseAt())));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("BLACKLIST_ERROR", e.getMessage()));
        }
    }

    @PostMapping("/blacklist/{patientId}/release")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.BlacklistRecord>> releaseBlacklist(@PathVariable String patientId) {
        try {
            return ResponseEntity.ok(ApiResult.ok(store.releaseBlacklist(patientId)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("BLACKLIST_ERROR", e.getMessage()));
        }
    }
}
