const LANG = {
    intro: {
        welcome: '欢迎使用港铁列车 PIDS 模拟器',
        description_1: '复刻香港港铁 R-Train / Q-Train 车厢门顶动态路线图（DRM）与到站显示屏，实时锁定一班港铁列车，全程随车逐站推进。',
        description_2: '请在右侧（手机端为下方）选择线路、方向、上车站并挑选要跟随的实时班次，点击「上车跟随！」。',
        description_3: '运行中点击顶部标题栏可随时换车或调整设置，轻触屏幕底部可呼出快捷栏（←/→ 切站、R 搭回程、1-4 切视图、B 切条屏框）。',
        languages: '语言',
        language: {
            zh: '简体中文',
            en: 'English'
        },
        disclaimer: '此网页与香港铁路有限公司无任何关联。基于 OliviaR13/mtr-pids-zh-cn 设计风格构建。',
        sources: '实时数据来源：mtr-paxload-proxy.oliviar.workers.dev · data.gov.hk',
        oss: '参考项目 mtr-pids-zh-cn'
    },
    settings: {
        title: '列车跟车设置',
        sections: {
            train: {
                title: '上车与跟车',
                mode: {
                    name: '运行模式',
                    live: '实时跟车（实车追踪）',
                    sim: '自动行车模拟'
                },
                route: '线路',
                direction: {
                    name: '行驶方向',
                    to: '往 {dir} 方向'
                },
                branch: {
                    name: '支线终点（模拟）',
                    auto: '默认主线'
                },
                station: '上车站 / 起点站',
                pick_train: '选择要上车跟随的实时列车',
                refresh_trains: '刷新班次',
                loading_trains: '正在获取该站实时列车班次…',
                no_trains: '当前暂无该方向实时班次，将自动等待发车',
                plat_label: '{p}号月台',
                to_dest: '往 {dest}',
                arriving_now: '即将抵达',
                departing_now: '正在开出',
                eta_min: '{m} 分钟',
                car_number: '所在车厢',
                car_item: '第 {n} 卡',
                car_first_class: '第 {n} 卡（头等）',
                mounted_side: {
                    name: '屏幕安装侧（决定本侧/对侧落车提示）',
                    left: '左侧车门上方',
                    right: '右侧车门上方'
                },
                sim_speed: {
                    name: '模拟行车倍率',
                    x1: '1x 标准',
                    x2: '2x 加速',
                    x4: '4x 快速演示'
                }
            },
            display: {
                title: '显示设置',
                view: {
                    name: '画面模式',
                    AUTO: '自动轮播（行驶路线图 / 载客量 / 到站提示）',
                    DRM: '仅动态路线图 (DRM)',
                    NEXT_STATION: '仅到站大字 + 月台空隙提示',
                    INTERCHANGE: '仅实时换乘班次',
                    PAX_LOAD: '仅实时车厢载客量'
                },
                map_style: {
                    name: '路线图样式',
                    SMART: '智能聚焦（局部放大）',
                    FULL: '全线全景（全部车站）'
                },
                adhoc: {
                    name: '特别提示画面',
                    NONE: '无',
                    DOOR_CLOSING: '请勿靠近车门',
                    MIND_GAP: '请小心月台空隙',
                    MIND_GAP_LEVEL: '请小心空隙及车厢月台高低差',
                    HOLD_HANDRAIL: '请紧握扶手',
                    MOVE_INSIDE: '乘客请尽量行入车厢中间',
                    ALIGHT_FIRST: '请先让乘客落车',
                    PRIORITY_SEAT: '请让座予长者或有需要人士',
                    NO_EATING: '入闸后及车厢内严禁饮食',
                    DO_NOT_LEAN: '请勿倚靠车门及扶手',
                    LOWER_VOLUME: '请调低说话及手机声量',
                    FIRST_CLASS: '东铁线头等车厢拍卡提示',
                    EAL_VIA_RAC: '东铁线途经马场（不停火炭）',
                    EAL_BORDER_BRANCH: '往罗湖／落马洲上水转车提示',
                    TRANSFER_LHP: '以宝琳为终点（往康城将军澳转车）',
                    TRANSFER_POA: '以康城为终点（往坑口／宝琳转车）',
                    KTL_SHORT_HOM: '观塘线以何文田为终点（往黄埔转下班车）',
                    NOT_IN_SERVICE: '本班列车不会载客',
                    TERMINATING: '本班列车以此站为终点站',
                    SERVICE_DELAY: '列车服务受阻（预计额外行车时间）',
                    EMERGENCY: '紧急事故'
                },
                cabin_bezel: '模拟车厢门顶条屏边框',
                interchange_eta: '显示换乘线路实时班次',
                route_header: '顶部栏使用线路主题色',
                weather: '顶部栏显示香港实时天气',
                keep_screen_on: '屏幕常亮'
            },
            generic: {
                fullscreen: {
                    entered: '退出全屏',
                    exited: '全屏显示'
                },
                start_live: '上车跟随！',
                start_sim: '开始模拟！'
            }
        }
    },
    data: {
        routes: {
            TWL: '荃湾线',
            KTL: '观塘线',
            ISL: '港岛线',
            TKL: '将军澳线',
            TCL: '东涌线',
            AEL: '机场快线',
            TML: '屯马线',
            EAL: '东铁线',
            SIL: '南港岛线',
            DRL: '迪士尼线'
        },
        stations: {
            DIS: '迪士尼',
            SOH: '海怡半岛', LET: '利东', WCH: '黄竹坑', OCP: '海洋公园',
            NOP: '北角', QUB: '鲗鱼涌', YAT: '油塘', TIK: '调景岭', TKO: '将军澳', LHP: '康城', HAH: '坑口', POA: '宝琳',
            HOK: '香港', KOW: '九龙', OLY: '奥运', NAC: '南昌', LAK: '荔景', TSY: '青衣', AIR: '机场', AWE: '博览馆', SUN: '欣澳', TUC: '东涌',
            TUM: '屯门', SIH: '兆康', TIS: '天水围', LOP: '朗屏', YUL: '元朗', KSR: '锦上路', TWW: '荃湾西', MEF: '美孚', AUS: '柯士甸', ETS: '尖东',
            HUH: '红磡', HOM: '何文田', TKW: '土瓜湾', SUW: '宋皇台', KAT: '启德', DIH: '钻石山', HIK: '显径', TAW: '大围', CKT: '车公庙', STW: '沙田围',
            CIO: '第一城', SHM: '石门', TSH: '大水坑', HEO: '恒安', MOS: '马鞍山', WKS: '乌溪沙',
            EXC: '会展', MKK: '旺角东', KOT: '九龙塘', SHT: '沙田', FOT: '火炭', RAC: '马场', UNI: '大学', TAP: '大埔墟', TWO: '太和', FAN: '粉岭',
            SHS: '上水', LOW: '罗湖', LMC: '落马洲',
            WHA: '黄埔', YMT: '油麻地', MOK: '旺角', PRE: '太子', SKM: '石硖尾', LOF: '乐富', WTS: '黄大仙', CHH: '彩虹', KOB: '九龙湾',
            NTK: '牛头角', KWT: '观塘', LAT: '蓝田',
            TSW: '荃湾', TWH: '大窝口', KWH: '葵兴', KWF: '葵芳', LCK: '荔枝角', CSW: '长沙湾', SSP: '深水埗', JOR: '佐敦', TST: '尖沙咀',
            ADM: '金钟', CEN: '中环',
            KET: '坚尼地城', HKU: '香港大学', SYP: '西营盘', SHW: '上环', WAC: '湾仔', CAB: '铜锣湾', TIH: '天后', FOH: '炮台山', TAK: '太古',
            SWH: '西湾河', SKW: '筲箕湾', HFC: '杏花村', CHW: '柴湾'
        }
    }
};

export default LANG;
