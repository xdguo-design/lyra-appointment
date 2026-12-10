# 统一预约平台（Appointment Platform）

从 `ehr-platform` 独立拆分出的全院级预约调度产品。

## 产品边界

- **保留在 EHR**：门诊挂号与排班号源（医师出诊排班、号源池、窗口挂号/退号）。
- **独立到本平台**：
  - 医技检查预约（含门诊医生单患者诊间预约、住院医生单患者预约、护士工作组已预约未执行医嘱修改、爽约黑名单）
  - 医技二次分诊台（报到取号、排队叫号、过号重排）
  - 住院床位预约（空床预留、满床候床、释放/核销）
  - 陪诊预约与派单（陪诊套餐、陪诊员排班、派单闭环）
  - 统一预约中心（聚合医技、床位、陪诊台账）

## 工程结构

- `backend/`：Java 21 + Spring Boot 3.3.13 独立后端服务（默认端口 `5201`）
- `frontend/`：Vue 3 + TypeScript + Vite 独立前端应用（默认端口 `5200`，代理 `/api` 至 `5201`）
- `docs/`：产品边界与 EHR 集成契约说明

## 独立菜单与外部嵌入入口

每个业务功能均为独立菜单与独立页面组件，不耦合：

- `/center`：统一预约中心
- `/opd/medtech-appointment`：门诊医生医技预约（控制台入口）
- `/embed/opd-medtech-appointment`：**对外独立嵌入页面**（无导航壳层，供 EHR 门诊医生站携带 `patientId` / `visitCode` / `workgroupId` 嵌入）
- `/ipd/medtech-appointment`：住院医生医技预约（控制台入口）
- `/embed/ipd-medtech-appointment`：**对外独立嵌入页面**（无导航壳层，供 EHR 住院医生站携带 `patientId` 嵌入）
- `/nurse/medtech-modify`：护士医技预约修改（按住院护士工作组展示已预约未执行医嘱，受医院提前修改时长参数控制）
- `/medtech/triage`：医技二次分诊台
- `/bed-reservation`：住院床位预约
- `/companion-booking`：陪诊预约与派单

## 本地运行

```bash
# 1. 启动后端 (5201)
cd backend
mvn spring-boot:run

# 2. 启动前端 (5200)
cd frontend
pnpm install
pnpm dev
```
