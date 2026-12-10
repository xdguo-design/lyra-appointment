package com.company.appointment.center;

import com.company.appointment.bed.BedReservationController;
import com.company.appointment.common.ApiResult;
import com.company.appointment.companion.CompanionController;
import com.company.appointment.medtech.MedtechAppointmentStore;
import com.company.appointment.medtech.MedtechScheduleStore;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;

/**
 * 统一预约中心聚合接口：聚合医技检查、住院床位、陪诊服务（不包含 EHR 门诊挂号与排班号源）。
 */
@RestController
@RequestMapping("/api/v1/appointment-center")
@CrossOrigin(origins = "*")
public class AppointmentCenterController {

    public record CenterRow(String domain, String bizNo, String patient, String item, String time, String status) {}

    private final MedtechAppointmentStore medtechStore;
    private final BedReservationController bedController;
    private final CompanionController companionController;

    public AppointmentCenterController(
        MedtechAppointmentStore medtechStore,
        BedReservationController bedController,
        CompanionController companionController
    ) {
        this.medtechStore = medtechStore;
        this.bedController = bedController;
        this.companionController = companionController;
    }

    @GetMapping("/rows")
    public ApiResult<List<CenterRow>> rows() {
        List<CenterRow> list = new ArrayList<>();
        medtechStore.getAllBookedOpdOrders().forEach(o ->
            list.add(new CenterRow("医技检查(门诊)", o.appointmentCode, o.patientName, o.items, o.appointmentDate + " " + o.appointmentTime, "已预约"))
        );
        medtechStore.getAllBookedIpdOrders().forEach(o ->
            list.add(new CenterRow("医技检查(住院)", o.appointmentCode, o.patientName + " (" + o.bedNo + ")", o.items, o.appointmentDate + " " + o.appointmentTime, o.nurseConfirmed ? "护士已确认" : "待护士核对"))
        );
        bedController.getAllRequests().forEach(b ->
            list.add(new CenterRow("住院床位", b.reserveNo.isBlank() ? b.certNo : b.reserveNo, b.patientName, b.targetWard + " · " + (b.reservedBedNo.isBlank() ? b.bedPref : b.reservedBedNo), b.expectedDate + " 拟入院",
                "RESERVED".equals(b.status) ? "已预留" : "WAITLIST".equals(b.status) ? "候床中" : "待预留"))
        );
        medtechStore.getCenterBookings().forEach(cb ->
            list.add(new CenterRow("中心预占(" + cb.patientType + ")", cb.apptCode, cb.patientName, cb.item, cb.apptSlot, "已预占时段"))
        );
        companionController.getOrders().forEach(c ->
            list.add(new CenterRow("陪诊服务", c.id, c.patientName, c.pkg, c.timeSlot,
                "ASSIGNED".equals(c.status) ? "已派单" : "IN_SERVICE".equals(c.status) ? "陪诊中" : "DONE".equals(c.status) ? "已完成" : "待派单"))
        );
        return ApiResult.ok(list);
    }

    @PostMapping("/slots/{slotCode}/lock")
    public ResponseEntity<ApiResult<MedtechScheduleStore.Slot>> lockSlot(@PathVariable String slotCode) {
        try {
            return ResponseEntity.ok(ApiResult.ok(medtechStore.lockSlotForCenter(slotCode)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("LOCK_ERROR", e.getMessage()));
        }
    }

    @PostMapping("/slots/{slotCode}/unlock")
    public ResponseEntity<ApiResult<MedtechScheduleStore.Slot>> unlockSlot(@PathVariable String slotCode) {
        try {
            return ResponseEntity.ok(ApiResult.ok(medtechStore.unlockSlotForCenter(slotCode)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("UNLOCK_ERROR", e.getMessage()));
        }
    }

    public record CenterBookRequest(String patientName, String patientId, String patientType, String item, String slotId) {}

    @PostMapping("/center-book")
    public ResponseEntity<ApiResult<MedtechAppointmentStore.CenterBookingRecord>> centerBook(@RequestBody CenterBookRequest req) {
        try {
            return ResponseEntity.ok(ApiResult.ok(
                medtechStore.bookFromCenter(req.patientName(), req.patientId(), req.patientType(), req.item(), req.slotId())
            ));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResult.fail("CENTER_BOOK_ERROR", e.getMessage()));
        }
    }
}
