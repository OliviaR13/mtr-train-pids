# 港铁列车 PIDS 模拟器（MTR Train PIDS）

复刻港铁 **R-Train / Q-Train** 车厢门顶动态路线图显示屏（DRM LCD）的纯静态网页模拟器，并接入香港铁路实时列车数据——可以选一班真实列车「上车跟随」，看着它逐站推进到终点。

设计体系源自 [OliviaR13/mtr-pids-zh-cn](https://github.com/OliviaR13/mtr-pids-zh-cn)（站台 PIDS 的简体中文版）。

## 功能

### 实时跟车

- 选择线路、方向与上车站，列出该站即将到达的实时列车班次；自动识别东铁线大埔墟、沙田等短途区间车，并按实际终点裁剪路线图。
- 选车「上车跟随」后，后台并行关联当前目标站与前方下一站的实时时刻，自动按秒倒计时走完「行驶中 → 即将抵达 → 停靠开门 → 关门开出 → 接力锁车至下一站」的全过程，直至抵达终点站，支持一键原站搭回程。

### 动态路线图（DRM）

- 复刻实车 LCD 视觉规范：顶部线路色标与「轉綫站」图例、右上角黄色「請由此門落車 / 請往另一邊落車」胶囊、灰色已过站段、白色行驶方向箭头、黄色黑边前方站圆点、闪烁的下一站、站点上方彩色竖条换乘标识。
- **智能聚焦**与**全线全景**两种布局可切换。

### 到站与关门画面

- 复刻门顶大字报站画面（如 `落馬洲 ○ Lok Ma Chau`），底部黄色「請小心月台空隙 Please mind the gap」警示带及双侧红色空隙警示图标。
- 关门阶段自动切换为「請勿靠近車門 Please stand back from the doors」。

### 实时数据

- 接入 [data.gov.hk Next Train API](https://data.gov.hk/en-data/dataset/mtr-data2-nexttrain-data) 与实时车厢载客量数据（`L` 宽敞 / `M` 适中 / `H` 挤迫），标注当前所在车厢及东铁线头等车厢（4/6 卡），同步延误状态（`isdelay`）。
- 途径换乘站（九龙塘、金钟、旺角、太子、钻石山、美孚、荔景、南昌、红磡、大围、油塘、调景岭等）时，实时查询换乘线路下一班列车的到站时间。
- 天气信息来自香港天文台开放数据。

### 双模式与快捷控制

- **实时跟车（LIVE）** 与 **自动行车模拟（SIM，1x/2x/4x 倍速）** 两种模式。
- 可选**车厢门顶条屏边框**模式，模拟实车条屏的显示比例。

| 快捷键 | 功能 |
| --- | --- |
| `←` / `→` | 切站 |
| `R` | 搭回程 |
| `0`–`4` | 切换视图 |
| `P` | 切换阶段 |
| `B` | 条屏边框 |
| `S` | 打开设置 |

## 快速启动

纯静态 HTML/CSS/JS，无构建步骤，克隆后起一个本地服务器即可：

```bash
git clone https://github.com/OliviaR13/mtr-train-pids.git
cd mtr-train-pids
python3 -m http.server 8000
```

浏览器访问 `http://localhost:8000`。

### URL 参数直达

支持用 URL 参数跳过设置页直接启动，例如东铁线往落马洲方向：

```text
http://localhost:8000/?route=EAL&dir=UP&sta=LMC&view=NEXT_STATION&autostart=1
```

| 参数 | 说明 |
| --- | --- |
| `route` | 线路代码（如 `EAL` 东铁线） |
| `dir` | 方向（`UP` / `DOWN`） |
| `sta` | 车站代码（如 `LMC` 落马洲） |
| `view` | 初始视图（如 `NEXT_STATION`） |
| `autostart` | `1` 为自动启动跟车 |

## 项目结构

```text
index.html                  入口页面
assets/
  css/                      样式（条屏、车头、覆盖层）
  font/                     本地字体（Noto Sans / Noto Serif HK）
  img/                      图标、载客量与天气图标
  js/
    main.js                 主逻辑
    train_api.js            实时列车数据接口
    train_tracker.js        跟车引擎
    train_ui.js             界面渲染
    weather_controller.js   天气数据
    config/                 设置与语言包（简体中文 / English）
    static/                 线路与站点静态数据
  lib/                      Vue 3 / Vue I18n（本地副本）
  media/                    防息屏视频
```

## 致谢与许可证

- 参考与视觉风格来源：[OliviaR13/mtr-pids-zh-cn](https://github.com/OliviaR13/mtr-pids-zh-cn) / [HKTSS/mtr-pids](https://github.com/HKTSS/mtr-pids)
- 实时数据来源：香港铁路开放数据（data.gov.hk）、香港天文台开放数据（HKO）
- 本项目为非官方模拟器，与港铁公司无关
- 采用 [Apache License 2.0](./LICENSE) 授权
