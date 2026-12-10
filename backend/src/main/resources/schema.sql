-- 统一预约平台 · 医技基础数据与排班（从 EHR medtech_* 表迁移而来）
-- 表名与 EHR 保持一致，便于对照与后续回流；去掉 EHR 的 BaseEntity 审计列（created_by 等）
-- 之外只保留业务列 + 一个 version 便于乐观并发演进。

CREATE TABLE IF NOT EXISTS medtech_device_type (
    type_code   VARCHAR(32)  PRIMARY KEY,
    type_name   VARCHAR(64)  NOT NULL,
    enabled     BOOLEAN      NOT NULL DEFAULT TRUE,
    sort_no     INT          NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS medtech_device_position (
    device_code   VARCHAR(32) NOT NULL,
    position_code VARCHAR(32) NOT NULL,
    position_name VARCHAR(64) NOT NULL,
    enabled       BOOLEAN     NOT NULL DEFAULT TRUE,
    sort_no       INT         NOT NULL DEFAULT 0,
    PRIMARY KEY (device_code, position_code)
);

CREATE TABLE IF NOT EXISTS medtech_device_method (
    device_code VARCHAR(32) NOT NULL,
    method_code VARCHAR(32) NOT NULL,
    method_name VARCHAR(64) NOT NULL,
    enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
    sort_no     INT         NOT NULL DEFAULT 0,
    PRIMARY KEY (device_code, method_code)
);

-- 服务组 = 排班模板 + 维护面（EHR medtech_service_group）
CREATE TABLE IF NOT EXISTS medtech_service_group (
    group_code            VARCHAR(32) PRIMARY KEY,
    group_name            VARCHAR(64) NOT NULL,
    exec_org              VARCHAR(64) NOT NULL,
    exec_workgroup_code   VARCHAR(64),
    device_type           VARCHAR(32),
    address               VARCHAR(128),
    appoint_type          VARCHAR(16) NOT NULL,
    appoint_mode          VARCHAR(16) NOT NULL,
    seat_num              INT         NOT NULL DEFAULT 1,
    appoint_days          INT         NOT NULL DEFAULT 14,
    delay_appoint_minutes INT         NOT NULL DEFAULT 30,
    slot_minutes          INT         NOT NULL DEFAULT 30,
    slot_capacity         INT         NOT NULL DEFAULT 4,
    work_start            VARCHAR(5)  NOT NULL DEFAULT '08:00',
    work_end              VARCHAR(5)  NOT NULL DEFAULT '17:00',
    rest_start            VARCHAR(5),
    rest_end              VARCHAR(5),
    period_defs           VARCHAR(512),
    enabled               BOOLEAN     NOT NULL DEFAULT TRUE,
    auto_enabled          BOOLEAN     NOT NULL DEFAULT FALSE,
    auto_source           VARCHAR(16) NOT NULL DEFAULT 'TEMPLATE',
    auto_lead_days        INT         NOT NULL DEFAULT 0,
    match_rule            VARCHAR(8)  NOT NULL DEFAULT 'pass',
    match_priority        INT         NOT NULL DEFAULT 1,
    -- 三渠道预约控制（EHR 把这三组平铺在同表；住院渠道 doctor 叫 clinical）
    opd_bookable          BOOLEAN NOT NULL DEFAULT FALSE,
    opd_center_bookable   BOOLEAN NOT NULL DEFAULT FALSE,
    opd_doctor_bookable   BOOLEAN NOT NULL DEFAULT FALSE,
    opd_self_bookable     BOOLEAN NOT NULL DEFAULT FALSE,
    opd_bookable_days     INT     NOT NULL DEFAULT 7,
    opd_delay_minutes     INT     NOT NULL DEFAULT 0,
    opd_release_minutes   INT     NOT NULL DEFAULT 0,
    ipd_bookable          BOOLEAN NOT NULL DEFAULT FALSE,
    ipd_center_bookable   BOOLEAN NOT NULL DEFAULT FALSE,
    ipd_clinical_bookable BOOLEAN NOT NULL DEFAULT FALSE,
    ipd_self_bookable     BOOLEAN NOT NULL DEFAULT FALSE,
    ipd_bookable_days     INT     NOT NULL DEFAULT 7,
    ipd_delay_minutes     INT     NOT NULL DEFAULT 0,
    ipd_release_minutes   INT     NOT NULL DEFAULT 0,
    chk_bookable          BOOLEAN NOT NULL DEFAULT FALSE,
    chk_center_bookable   BOOLEAN NOT NULL DEFAULT FALSE,
    chk_self_bookable     BOOLEAN NOT NULL DEFAULT FALSE,
    chk_bookable_days     INT     NOT NULL DEFAULT 7,
    chk_delay_minutes     INT     NOT NULL DEFAULT 0,
    chk_release_minutes   INT     NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS medtech_service_group_item (
    group_code    VARCHAR(32)  NOT NULL,
    item_code     VARCHAR(32)  NOT NULL,
    item_name     VARCHAR(120) NOT NULL,
    position_code VARCHAR(32),
    position_name VARCHAR(64),
    method_code   VARCHAR(32),
    method_name   VARCHAR(64),
    seat_num      INT          NOT NULL DEFAULT 1,
    enabled       BOOLEAN      NOT NULL DEFAULT TRUE,
    PRIMARY KEY (group_code, item_code)
);

ALTER TABLE medtech_service_group_item ADD COLUMN IF NOT EXISTS position_code VARCHAR(32);
ALTER TABLE medtech_service_group_item ADD COLUMN IF NOT EXISTS position_name VARCHAR(64);
ALTER TABLE medtech_service_group_item ADD COLUMN IF NOT EXISTS method_code   VARCHAR(32);
ALTER TABLE medtech_service_group_item ADD COLUMN IF NOT EXISTS method_name   VARCHAR(64);

CREATE TABLE IF NOT EXISTS medtech_group_notice (
    group_code     VARCHAR(32)  NOT NULL,
    notice_code    VARCHAR(32)  NOT NULL,
    notice_content VARCHAR(256) NOT NULL,
    enabled        BOOLEAN      NOT NULL DEFAULT TRUE,
    PRIMARY KEY (group_code, notice_code)
);

CREATE TABLE IF NOT EXISTS medtech_group_staff (
    group_code VARCHAR(32) NOT NULL,
    staff_code VARCHAR(64) NOT NULL,
    PRIMARY KEY (group_code, staff_code)
);

-- 科室范围名单（EHR V217：channel=OPD|IPD，mode=WHITELIST|BLACKLIST，dept_code 存执行工作组编码）
CREATE TABLE IF NOT EXISTS medtech_group_dept (
    group_code VARCHAR(32) NOT NULL,
    channel    VARCHAR(8)  NOT NULL,
    dept_code  VARCHAR(64) NOT NULL,
    mode       VARCHAR(16) NOT NULL DEFAULT 'WHITELIST',
    enabled    BOOLEAN     NOT NULL DEFAULT TRUE,
    PRIMARY KEY (group_code, channel, dept_code)
);

CREATE TABLE IF NOT EXISTS medtech_closed_day (
    group_code  VARCHAR(32) NOT NULL,
    closed_date VARCHAR(10) NOT NULL,
    reason      VARCHAR(256),
    PRIMARY KEY (group_code, closed_date)
);

CREATE TABLE IF NOT EXISTS medtech_group_holiday (
    group_code VARCHAR(32) NOT NULL,
    date_text  VARCHAR(10) NOT NULL,
    holiday    VARCHAR(16) NOT NULL,
    reason     VARCHAR(256),
    PRIMARY KEY (group_code, date_text)
);

CREATE TABLE IF NOT EXISTS medtech_schedule_slot (
    slot_code    VARCHAR(64) PRIMARY KEY,
    group_code   VARCHAR(32) NOT NULL,
    date_text    VARCHAR(10) NOT NULL,
    start_time   VARCHAR(5)  NOT NULL,
    end_time     VARCHAR(5)  NOT NULL,
    can_num      INT         NOT NULL DEFAULT 0,
    reserved_num INT         NOT NULL DEFAULT 0,
    reserved_flag BOOLEAN    NOT NULL DEFAULT FALSE,
    slot_status  VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    locked_by    VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS ix_medtech_slot_group_date ON medtech_schedule_slot (group_code, date_text);

-- 执行工作组 / 人员目录：独立平台暂无组织主数据，用种子表承载（可在 DB 里直接维护）
CREATE TABLE IF NOT EXISTS medtech_exec_workgroup (
    workgroup_code   VARCHAR(64) PRIMARY KEY,
    workgroup_name   VARCHAR(64) NOT NULL,
    source_dept_code VARCHAR(64),
    source_dept_name VARCHAR(64)
);

CREATE TABLE IF NOT EXISTS medtech_staff_directory (
    staff_code   VARCHAR(64) PRIMARY KEY,
    display_name VARCHAR(64)
);
