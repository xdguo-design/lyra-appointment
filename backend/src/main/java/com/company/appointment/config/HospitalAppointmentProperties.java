package com.company.appointment.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 医院级预约业务参数配置。
 */
@ConfigurationProperties(prefix = "appointment.hospital")
public class HospitalAppointmentProperties {

    /**
     * 护士端允许修改已预约医嘱的最小提前时长（分钟）。
     * 距预约开始不足该时长时，系统锁定改约与取消。
     */
    private int nurseModifyLeadMinutes = 60;

    public int getNurseModifyLeadMinutes() {
        return nurseModifyLeadMinutes;
    }

    public void setNurseModifyLeadMinutes(int nurseModifyLeadMinutes) {
        this.nurseModifyLeadMinutes = nurseModifyLeadMinutes;
    }
}
