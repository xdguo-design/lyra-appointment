package com.company.appointment.medtech;

import com.company.appointment.common.ApiResult;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/triage")
@CrossOrigin(origins = "*")
public class MedtechTriageController {

    private final MedtechAppointmentStore store;

    public MedtechTriageController(MedtechAppointmentStore store) {
        this.store = store;
    }

    @GetMapping("/tickets")
    public ApiResult<List<MedtechAppointmentStore.TriageTicket>> tickets(
        @RequestParam(required = false) String execOrg,
        @RequestParam(required = false) String groupCode
    ) {
        return ApiResult.ok(store.getTriageTickets(execOrg, groupCode));
    }

    @PostMapping("/tickets/{id}/checkin")
    public ApiResult<MedtechAppointmentStore.TriageTicket> checkin(@PathVariable String id) {
        return ApiResult.ok(store.checkInTriage(id));
    }

    public record MoveRequest(String direction) {}

    @PostMapping("/tickets/{id}/move")
    public ApiResult<List<MedtechAppointmentStore.TriageTicket>> move(@PathVariable String id, @RequestBody MoveRequest req) {
        return ApiResult.ok(store.moveTriage(id, req.direction()));
    }

    @PostMapping("/tickets/{id}/pass")
    public ApiResult<MedtechAppointmentStore.TriageTicket> pass(@PathVariable String id) {
        return ApiResult.ok(store.passTriage(id));
    }

    @PostMapping("/tickets/{id}/recall")
    public ApiResult<MedtechAppointmentStore.TriageTicket> recall(@PathVariable String id) {
        return ApiResult.ok(store.recallTriage(id));
    }

    @PostMapping("/tickets/{id}/toggle-urgent")
    public ApiResult<MedtechAppointmentStore.TriageTicket> toggleUrgent(@PathVariable String id) {
        return ApiResult.ok(store.toggleUrgentTriage(id));
    }

    @PostMapping("/tickets/{id}/finish")
    public ApiResult<MedtechAppointmentStore.TriageTicket> finish(@PathVariable String id) {
        return ApiResult.ok(store.finishTriage(id));
    }
}
