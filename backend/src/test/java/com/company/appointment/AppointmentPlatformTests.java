package com.company.appointment;

import com.company.appointment.medtech.MedtechAppointmentStore;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class AppointmentPlatformTests {

    @Autowired
    private MedtechAppointmentStore store;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void standaloneDatabaseContainsMigratedAppointmentTables() {
        Integer apptCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM MEDTECH_APPOINTMENT", Integer.class);
        Integer bedCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM BED_RESERVATION", Integer.class);
        Integer compCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM OPD_COMPANION_ORDER", Integer.class);
        assertNotNull(apptCount);
        assertNotNull(bedCount);
        assertNotNull(compCount);
        assertTrue(apptCount > 0 && bedCount > 0 && compCount > 0);
    }

    @Test
    void opdPatientOrdersOnlyReturnsPaidUnexecutedForSinglePatient() {
        Map<String, Object> ctx = store.getOpdPatientContext("P008912", "心内科一诊疗组");
        @SuppressWarnings("unchecked")
        List<MedtechAppointmentStore.OpdOrder> orders = (List<MedtechAppointmentStore.OpdOrder>) ctx.get("orders");
        assertFalse(orders.isEmpty());
        assertTrue(orders.stream().allMatch(o -> "P008912".equals(o.patientId) && o.paid && !o.executed));
    }

    @Test
    void opdBlacklistedPatientCannotBook() {
        assertThrows(IllegalStateException.class, () -> store.bookOpdOrder("OPD-APP-103", "m1"));
    }

    @Test
    void nurseWorkgroupExcludesExecutedAndUnbookedAndEnforcesLeadTimeLock() {
        store.updateLeadMinutes(60);
        Map<String, Object> data = store.getNurseWorkgroupOrders("心内一病区");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) data.get("items");

        // IPD-APP-205 is executed -> must be excluded; IPD-APP-201/202 are UNBOOKED -> must be excluded
        assertTrue(items.stream().noneMatch(m -> {
            var o = (MedtechAppointmentStore.IpdOrder) m.get("order");
            return o.executed || "UNBOOKED".equals(o.status);
        }));

        // IPD-APP-206 is 40 mins away (< 60 mins) -> must be locked and reject reschedule/cancel
        assertThrows(IllegalStateException.class, () -> store.rescheduleByNurse("IPD-APP-206", "u1", "WHEELCHAIR", "测试改约"));
        assertThrows(IllegalStateException.class, () -> store.cancelIpdOrder("IPD-APP-206", true));

        // IPD-APP-204 is 1020 mins away (>= 60 mins) -> allowed to reschedule
        var updated = store.rescheduleByNurse("IPD-APP-204", "s2", "STRETCHER", "患者检查冲突");
        assertEquals("09:00-09:30", updated.appointmentTime);
    }
}
