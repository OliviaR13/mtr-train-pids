# 港铁列车 PIDS 模拟器（MTR Train PIDS）

基于 [OliviaR13/mtr-pids-zh-cn](https://github.com/OliviaR13/mtr-pids-zh-cn) 的设计体系与香港港铁 **R-Train / Q-Train** 车厢门顶动态路线图显示屏（DRM LCD）构建的纯静态网页模拟器。

## 核心特性

- **实时跟车引擎（跟着实车逐站推进）**：选择线路、方向与上车站后，直接列出该站即将到达的实时列车班次（自动识别如东铁线大埔墟/沙田等短途区间车并裁剪路线图）；选车「上车跟随」后，后台并行关联当前目标站与前方下一站的实时时刻，自动按秒倒计时完成「行驶中 → 即将抵达 → 停靠开门 → 关门开出 → 接力锁车至下一站」的全程跟车，直至抵达终点站（支持一键原站搭回程）。
- **动态路线图（DRM）**：复刻港铁 R-Train / Q-Train 车厢 LCD 视觉规范——顶部线路色标与「轉綫站」图例、右上角黄色「請由此門落車 / 請往另一邊落車」胶囊、灰色已过站段、白色行驶方向箭头、黄色黑边前方站圆点与闪烁下一站、站点上方彩色竖条换乘标识；支持**智能聚焦**与**全线全景**两种布局。
- **到站与月台空隙画面**：复刻实车门顶大字报站画面（如 `落馬洲 ○ Lok Ma Chau` + 底部黄色 `請小心月台空隙 Please mind the gap` 警示带及双侧红色空隙警示图标），关门阶段自动切换为 `請勿靠近車門 Please stand back from the doors`。
- **实时列车与车厢载客量接入**：
  - 优先接入 `https://mtr-paxload-proxy.oliviar.workers.dev/` 获取实时到站时间、月台编号、列车编组与逐卡载客量（`L` 宽敞 / `M` 适中 / `H` 挤迫），并标注**当前所在车厢**及东铁线**头等车厢（4/6 卡）**。
  - 同步接入香港政府开放数据 [data.gov.hk Next Train API](https://data.gov.hk/en-data/dataset/mtr-data2-nexttrain-data) 作为回退数据源与延误状态（`isdelay`）来源。
- **实时换乘接驳班次**：途径换乘站（如九龙塘、金钟、旺角、太子、钻石山、美孚、荔景、南昌、红磡、大围、油塘、调景岭等）时，实时查询换乘线路的下一班列车到站时间。
- **双模式与快捷控制**：支持**实时跟车（LIVE）**与**自动行车模拟（SIM，1x/2x/4x 倍速）**，可选**车厢门顶条屏边框**模式；支持快捷键切站（`←`/`→`）、搭回程（`R`）、切换视图（`0`-`4`）、切换阶段（`P`）、条屏边框（`B`）、打开设置（`S`）。

## 快速启动

纯静态 HTML/CSS/JS，无需构建步骤：

```bash
python3 -m http.server 8000
```

在浏览器访问 `http://localhost:8000` 即可。

支持 URL 参数直达（例如直接跳过设置页自动启动）：

```text
http://localhost:8000/?route=EAL&dir=UP&sta=LMC&view=NEXT_STATION&autostart=1
```

## 致谢与许可证

- 参考与视觉风格来源：[OliviaR13/mtr-pids-zh-cn](https://github.com/OliviaR13/mtr-pids-zh-cn) / [HKTSS/mtr-pids](https://github.com/HKTSS/mtr-pids)
- 实时数据来源：`mtr-paxload-proxy.oliviar.workers.dev`、香港铁路开放数据（data.gov.hk）、香港天文台开放数据（HKO）
- 采用 [Apache License 2.0](./LICENSE) 授权
