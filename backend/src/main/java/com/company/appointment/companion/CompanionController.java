package com.company.appointment.companion;

import com.company.appointment.common.ApiResult;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 陪诊预约与派单控制器：不预置任何假患者或假陪诊员 Mock 数据，由业务运行产生真实记录。
 */
@RestController
@RequestMapping("/api/v1/companion")
@CrossOrigin(origins = "*")
public class CompanionController {

    public static class CompanionOrder {
        public String id;
        public String patientName;
        public String patientTag;
        public String pkg;
        public String timeSlot;
        public String location;
        public String note;
        public String status; // PENDING | ASSIGNED | IN_SERVICE | DONE | CANCELLED
        public String staffId;
        public String staffName;

        public CompanionOrder(String id, String patientName, String patientTag, String pkg, String timeSlot,
                              String location, String note, String status, String staffId, String staffName) {
            this.id = id;
            this.patientName = patientName;
            this.patientTag = patientTag;
            this.pkg = pkg;
            this.timeSlot = timeSlot;
            this.location = location;
            this.note = note;
            this.status = status;
            this.staffId = staffId;
            this.staffName = staffName;
        }
    }

    public static class CompanionStaff {
        public String id;
        public String name;
        public String level;
        public String rating;
        public String skills;
        public String shift;
        public String status; // IDLE | BUSY
        public String orgName;
        public String certNo;
        public String healthValidUntil;
        public boolean criminalCheckPassed;
        public int trainingHours;

        public CompanionStaff(String id, String name, String level, String rating, String skills, String shift, String status,
                              String orgName, String certNo, String healthValidUntil, boolean criminalCheckPassed, int trainingHours) {
            this.id = id;
            this.name = name;
            this.level = level;
            this.rating = rating;
            this.skills = skills;
            this.shift = shift;
            this.status = status;
            this.orgName = orgName;
            this.certNo = certNo;
            this.healthValidUntil = healthValidUntil;
            this.criminalCheckPassed = criminalCheckPassed;
            this.trainingHours = trainingHours;
        }

        public boolean isCompliant() {
            return criminalCheckPassed
                && certNo != null && !certNo.isBlank()
                && healthValidUntil != null && healthValidUntil.compareTo(java.time.LocalDate.now().toString()) >= 0
                && trainingHours >= 40;
        }
    }

    private final List<CompanionOrder> orders = new ArrayList<>();
    private final List<CompanionStaff> staffList = new ArrayList<>();
    private final AtomicInteger seq = new AtomicInteger(1000);

    public List<CompanionOrder> getOrders() {
        return orders;
    }

    @GetMapping("/overview")
    public ApiResult<Map<String, Object>> overview() {
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("orders", orders);
        res.put("staff", staffList);
        return ApiResult.ok(res);
    }

    public record CreateOrderRequest(String patientName, String pkg, String timeSlot, String location) {}

    @PostMapping("/orders")
    public synchronized ApiResult<CompanionOrder> create(@RequestBody CreateOrderRequest req) {
        String id = "CMP-" + seq.incrementAndGet();
        String name = (req.patientName() == null || req.patientName().isBlank()) ? "新患者" : req.patientName().trim();
        CompanionOrder order = new CompanionOrder(id, name, "门诊预约", req.pkg(), req.timeSlot(), req.location(), "前台新建陪诊预约单", "PENDING", "", "");
        orders.add(0, order);
        return ApiResult.ok(order);
    }

    public record AssignRequest(String staffId) {}

    @PostMapping("/orders/{id}/assign")
    public synchronized ResponseEntity<ApiResult<CompanionOrder>> assign(@PathVariable String id, @RequestBody AssignRequest req) {
        CompanionOrder order = orders.stream().filter(o -> o.id.equals(id)).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("未找到陪诊单"));
        CompanionStaff staff = staffList.stream().filter(s -> s.id.equals(req.staffId())).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("未找到陪诊员"));
        if (!staff.isCompliant()) {
            return ResponseEntity.badRequest().body(ApiResult.fail("COMPANION_NOT_COMPLIANT",
                "陪诊员 " + staff.name + " 资质未完备（须具备培训合格证/健康证/无犯罪证明/培训≥40学时），禁止派单"));
        }
        order.staffId = staff.id;
        order.staffName = staff.name;
        order.status = "ASSIGNED";
        staff.status = "BUSY";
        return ResponseEntity.ok(ApiResult.ok(order));
    }

    public record StatusRequest(String status) {}

    @PostMapping("/orders/{id}/status")
    public synchronized ApiResult<CompanionOrder> updateStatus(@PathVariable String id, @RequestBody StatusRequest req) {
        CompanionOrder order = orders.stream().filter(o -> o.id.equals(id)).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("未找到陪诊单"));
        order.status = req.status();
        if ("DONE".equals(req.status()) || "CANCELLED".equals(req.status())) {
            staffList.stream().filter(s -> s.id.equals(order.staffId)).findFirst().ifPresent(s -> s.status = "IDLE");
        }
        return ApiResult.ok(order);
    }
}
