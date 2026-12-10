-- 从 EHR 生产库导出的医技主数据（2026-12-07 快照）。
-- 只在表为空时插入（application.yml 里 spring.sql.init.mode=always + 这里的 NOT EXISTS 守卫），
-- 因此在平台上后续维护的数据不会被重启覆盖。

-- 设备类型（8 项，EHR medtech_device_type）
INSERT INTO medtech_device_type (type_code, type_name, enabled, sort_no)
SELECT * FROM (VALUES
    ('1',   '螺旋CT',   TRUE, 1),
    ('2',   '磁共振',   TRUE, 2),
    ('4',   '普通放射', TRUE, 4),
    ('8',   '核医学',   TRUE, 8),
    ('16',  '彩色超声', TRUE, 16),
    ('32',  '内窥镜',   TRUE, 32),
    ('41',  '乳腺钼靶', TRUE, 41),
    ('128', '介入',     TRUE, 128)
) AS v(type_code, type_name, enabled, sort_no)
WHERE NOT EXISTS (SELECT 1 FROM medtech_device_type);

-- 检查部位（EHR medtech_device_position）
INSERT INTO medtech_device_position (device_code, position_code, position_name, enabled, sort_no)
SELECT * FROM (VALUES
    ('1', 'POS-ABDOMEN', '腹部', TRUE, 1),
    ('1', 'POS-CHEST',   '胸部', TRUE, 2),
    ('1', 'POS-HEAD',    '头部', TRUE, 3)
) AS v(device_code, position_code, position_name, enabled, sort_no)
WHERE NOT EXISTS (SELECT 1 FROM medtech_device_position);

-- 检查方法（EHR medtech_device_method）
INSERT INTO medtech_device_method (device_code, method_code, method_name, enabled, sort_no)
SELECT * FROM (VALUES
    ('1', 'MTH-ENHANCED', '增强', TRUE, 1),
    ('1', 'MTH-PLAIN',    '平扫', TRUE, 2)
) AS v(device_code, method_code, method_name, enabled, sort_no)
WHERE NOT EXISTS (SELECT 1 FROM medtech_device_method);

-- 服务组（EHR medtech_service_group：4 个真实组）
INSERT INTO medtech_service_group (
    group_code, group_name, exec_org, exec_workgroup_code, device_type, appoint_type, appoint_mode, seat_num, appoint_days,
    delay_appoint_minutes, slot_minutes, slot_capacity, work_start, work_end, rest_start, rest_end,
    enabled, opd_bookable, opd_center_bookable, opd_doctor_bookable, opd_self_bookable,
    ipd_bookable, ipd_center_bookable, ipd_clinical_bookable, ipd_self_bookable
)
SELECT * FROM (VALUES
    ('MT-SG-CT',  'CT 检查预约',  '放射科', 'WG-MEDTECH-CT', '1',  'TIMESLOT', 'POSITION', 1, 14, 60, 30, 4, '08:00', '17:00', '12:00', '13:30', TRUE, TRUE, TRUE, TRUE, FALSE, TRUE, TRUE, TRUE, FALSE),
    ('MT-SG-ECG', '心电检查预约', '功能科', NULL,            NULL, 'REALTIME', 'APPLY',    1,  3, 15, 30, 0, '08:00', '17:00', '12:00', '13:30', TRUE, TRUE, TRUE, TRUE, FALSE, TRUE, TRUE, TRUE, FALSE),
    ('MT-SG-LAB', '检验采血预约', '检验科', NULL,            NULL, 'TIMESLOT', 'ITEM',     1,  7,  0, 15, 6, '07:30', '11:30', NULL,    NULL,    TRUE, TRUE, TRUE, TRUE, FALSE, TRUE, TRUE, TRUE, FALSE),
    ('MT-SG-US',  '超声检查预约', '超声科', 'WG-MEDTECH-US', '16', 'TIMESLOT', 'ITEM',     1,  7, 30, 20, 3, '08:00', '16:00', '12:00', '13:30', TRUE, TRUE, TRUE, TRUE, FALSE, TRUE, TRUE, TRUE, FALSE)
) AS v(group_code, group_name, exec_org, exec_workgroup_code, device_type, appoint_type, appoint_mode, seat_num, appoint_days,
       delay_appoint_minutes, slot_minutes, slot_capacity, work_start, work_end, rest_start, rest_end,
       enabled, opd_bookable, opd_center_bookable, opd_doctor_bookable, opd_self_bookable,
       ipd_bookable, ipd_center_bookable, ipd_clinical_bookable, ipd_self_bookable)
WHERE NOT EXISTS (SELECT 1 FROM medtech_service_group);

-- 服务组可约项目（EHR medtech_service_group_item）
INSERT INTO medtech_service_group_item (group_code, item_code, item_name, seat_num, enabled)
SELECT * FROM (VALUES
    ('MT-SG-CT',  'ITEM-CT-CHEST', '胸部CT平扫', 1, TRUE),
    ('MT-SG-LAB', 'ITEM-ELYTE',    '电解质四项', 1, TRUE),
    ('MT-SG-LAB', 'ITEM-LIVER',    '肝功能',     1, TRUE),
    ('MT-SG-LAB', 'ITEM-URINE',    '尿常规',     1, TRUE)
) AS v(group_code, item_code, item_name, seat_num, enabled)
WHERE NOT EXISTS (SELECT 1 FROM medtech_service_group_item);

-- 医技执行工作组（EHR 读 work_group 主数据；独立平台用种子表承载）
INSERT INTO medtech_exec_workgroup (workgroup_code, workgroup_name, source_dept_code, source_dept_name)
SELECT * FROM (VALUES
    ('WG-MEDTECH-CT', 'CT技师组',    'DEPT-RAD', '医学影像科'),
    ('WG-MEDTECH-MR', '核磁技师组',  'DEPT-RAD', '医学影像科'),
    ('WG-MEDTECH-US', '超声技师组',  'DEPT-US',  '超声医学科')
) AS v(workgroup_code, workgroup_name, source_dept_code, source_dept_name)
WHERE NOT EXISTS (SELECT 1 FROM medtech_exec_workgroup);

-- 可登记人员目录（EHR 读 auth_account；独立平台用种子表承载）
INSERT INTO medtech_staff_directory (staff_code, display_name)
SELECT * FROM (VALUES
    ('tech.zhang', '张技师'),
    ('tech.li',    '李技师'),
    ('tech.wang',  '王技师'),
    ('nurse.zhao', '赵护士长')
) AS v(staff_code, display_name)
WHERE NOT EXISTS (SELECT 1 FROM medtech_staff_directory);
