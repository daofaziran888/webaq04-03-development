# 光缆巡检记录

登记光缆区段与杆塔信息，管理光时域测试与故障定位，生成巡线报告与统计。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/views/SpliceExceedView.vue   接头熔接损耗超标查证视图（/splice-exceed）
│   ├── src/views/SpliceReviewBoard.vue  接头/光时域工作台共用的复查待办看板
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/domain/splice-review.ts      超标查证与光时域复查领域规则（纯函数）
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/api/review-service.ts  复查待办：发起、接手、更正、补证、办结编排
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── e2e-check/                CDP 驱动的生产版端到端核验脚本（Chromium 390×844）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 光缆区段 | `segment` | 光缆区段 | 区段编号、起点位置、终点位置 |
| 杆塔记录 | `pole` | 杆塔记录 | 杆塔编号、杆塔类型、经纬坐标 |
| 光时域测试 | `ot` | 光时域测试 | 区段编号、测试波长、衰减值 |
| 接头记录 | `splice` | 接头记录 | 接头编号、接头位置、熔接损耗 |
| 路径变更 | `route` | 路径变更 | 原路径、新路径、变更原因 |
| 故障定位 | `fault` | 故障定位 | 区段编号、断点距离、发现时间 |
| 抢修记录 | `recover` | 抢修记录 | 故障编号、抢修方案、恢复时间 |
| 余量记录 | `margin` | 余量记录 | 区段编号、备缆长度、盘留位置 |
| 仪器台账 | `device` | 仪器台账 | 仪器编号、仪器型号、校准日期 |
| 现场照片 | `photo` | 现场照片 | 照片编号、拍摄对象、杆塔编号 |
| 鸟害记录 | `colony` | 鸟害记录 | 区段编号、鸟粪等级、防护措施 |
| 标识标记 | `posted` | 标识标记 | 标桩编号、标桩类型、位置描述 |
| 巡线合同 | `contract` | 巡线合同 | 合同文档号、巡线范围、服务商名 |
| 巡线安排 | `plan` | 巡线安排 | 区段编号、计划日期、巡线人员 |
| 巡线报告 | `report` | 巡线报告 | 巡线日期、区段编号、发现问题 |
| 资料归档 | `archive` | 资料归档 | 档案编号、归档日期、档案类型 |
| 统计数据 | `stats` | 统计数据 | 统计月份、巡线里程、故障次数 |
| 巡线交接 | `handover` | 巡线交接 | 交出人员、接手人员、交接区段 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `fiber-patrol-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 接头熔接损耗超标查证与光时域复查

- 超标查证视图（导航「接头超标查证」或 `/splice-exceed`）列出实际接头及有效读数，
  熔接损耗严格大于 0.5 dB 的接头置顶；空白、非数字读数归入无效读数，不参与超标判定。
  首条超标接头默认展开超标原因，窄视口下从文档顶部 900px 内即可发起光时域测试复查。
- 复查待办独立持久化在 `fiber-patrol-desk:splice-reviews`，不改动既有接头记录的数据结构，
  跨模块复查与原 18 个模块完全兼容；接头记录的读数更正仍写回同一条接头。
- 每笔复查有固定接手号（RC-0001 起）。测试员在光时域测试工作台凭接手号接手，
  并发领取只生效一次；关闭页面再开，在办与已完成结果都能凭原接手号分别查到。
- 复查锁定「本次区段 + 同一接头」，同区段另一接头的读数不能抵充；读数被更正后，
  原读数在复查单内失效留痕，不能再直接形成完成记录。
- 两条办结路径：测试工作台可查证同一接头的更正读数时，测试员「确认更正」继续办理；
  仍需现场重新核对时，更正人在接头工作台凭原接手号接回复查并补证，再由测试员办结。
  已完成复测永久回查当时确认的读数与办理方式。
- 单元测试：`cd frontend && npm test`（含 `tests/splice-review.test.ts`）。
- 生产版端到端核验：`cd frontend && npm run build && npx vite preview --port 4173`，
  再在 `e2e-check/` 下执行 `node browser-check.mjs`（需要本机 Chromium）。
