'use strict';

export class Route {
    constructor({
        initials,
        name,
        color,
        darkText = false,
        carCount = 8,
        firstClassCar = null,
        directionInfo = [],
        stationsUp = [],
        branches = null,
        avgRunSeconds = 110
    }) {
        this.initials = initials;
        this.name = name;
        this.color = color;
        this.darkText = darkText;
        this.carCount = carCount;
        this.firstClassCar = firstClassCar;
        this.directionInfo = directionInfo;
        this.stationsUp = stationsUp;
        this.branches = branches;
        this.avgRunSeconds = avgRunSeconds;
    }

    get stations() {
        return this.stationsUp;
    }
}

export class Station {
    constructor(initials, name, color = '#002b54') {
        this.initials = initials;
        this.name = name;
        this.color = color;
    }
}

export const DisplayView = {
    AUTO: 'AUTO',
    DRM: 'DRM',
    NEXT_STATION: 'NEXT_STATION',
    INTERCHANGE: 'INTERCHANGE',
    PAX_LOAD: 'PAX_LOAD'
};

export const MapStyle = {
    SMART: 'SMART',
    FULL: 'FULL'
};

export const JourneyPhase = {
    CRUISING: 'CRUISING',
    ARRIVING: 'ARRIVING',
    DOCKED: 'DOCKED',
    DEPARTING: 'DEPARTING'
};

export const RouteList = {
    KTL: new Route({
        initials: 'KTL',
        name: '觀塘綫|Kwun Tong Line',
        color: '#1a9431',
        carCount: 8,
        directionInfo: ['TIK', 'WHA'],
        stationsUp: ['WHA', 'HOM', 'YMT', 'MOK', 'PRE', 'SKM', 'KOT', 'LOF', 'WTS', 'DIH', 'CHH', 'KOB', 'NTK', 'KWT', 'LAT', 'YAT', 'TIK'],
        avgRunSeconds: 105
    }),
    TWL: new Route({
        initials: 'TWL',
        name: '荃灣綫|Tsuen Wan Line',
        color: '#ff0000',
        carCount: 8,
        directionInfo: ['TSW', 'CEN'],
        stationsUp: ['CEN', 'ADM', 'TST', 'JOR', 'YMT', 'MOK', 'PRE', 'SSP', 'CSW', 'LCK', 'MEF', 'LAK', 'KWF', 'KWH', 'TWH', 'TSW'],
        avgRunSeconds: 100
    }),
    ISL: new Route({
        initials: 'ISL',
        name: '港島綫|Island Line',
        color: '#007dc5',
        carCount: 8,
        directionInfo: ['CHW', 'KET'],
        stationsUp: ['KET', 'HKU', 'SYP', 'SHW', 'CEN', 'ADM', 'WAC', 'CAB', 'TIH', 'FOH', 'NOP', 'QUB', 'TAK', 'SWH', 'SKW', 'HFC', 'CHW'],
        avgRunSeconds: 100
    }),
    TKL: new Route({
        initials: 'TKL',
        name: '將軍澳綫|Tseung Kwan O Line',
        color: '#7d499d',
        carCount: 8,
        directionInfo: ['POA;LHP', 'NOP'],
        stationsUp: ['NOP', 'QUB', 'YAT', 'TIK', 'TKO', 'HAH', 'POA', 'LHP'],
        branches: {
            POA: ['NOP', 'QUB', 'YAT', 'TIK', 'TKO', 'HAH', 'POA'],
            LHP: ['NOP', 'QUB', 'YAT', 'TIK', 'TKO', 'LHP'],
            TIK: ['LHP', 'TKO', 'TIK']
        },
        avgRunSeconds: 120
    }),
    TCL: new Route({
        initials: 'TCL',
        name: '東涌綫|Tung Chung Line',
        color: '#f7943e',
        darkText: true,
        carCount: 8,
        directionInfo: ['TUC', 'HOK'],
        stationsUp: ['HOK', 'KOW', 'OLY', 'NAC', 'LAK', 'TSY', 'SUN', 'TUC'],
        avgRunSeconds: 180
    }),
    AEL: new Route({
        initials: 'AEL',
        name: '機場快綫|Airport Express',
        color: '#00888a',
        carCount: 8,
        directionInfo: ['AWE', 'HOK'],
        stationsUp: ['HOK', 'KOW', 'TSY', 'AIR', 'AWE'],
        avgRunSeconds: 300
    }),
    TML: new Route({
        initials: 'TML',
        name: '屯馬綫|Tuen Ma Line',
        color: '#923011',
        carCount: 8,
        directionInfo: ['TUM', 'WKS'],
        stationsUp: [
            'WKS', 'MOS', 'HEO', 'TSH', 'SHM', 'CIO', 'STW', 'CKT', 'TAW', 'HIK',
            'DIH', 'KAT', 'SUW', 'TKW', 'HOM', 'HUH', 'ETS', 'AUS', 'NAC', 'MEF',
            'TWW', 'KSR', 'YUL', 'LOP', 'TIS', 'SIH', 'TUM'
        ],
        avgRunSeconds: 125
    }),
    EAL: new Route({
        initials: 'EAL',
        name: '東鐵綫|East Rail Line',
        color: '#53b7e8',
        darkText: true,
        carCount: 9,
        firstClassCar: { UP: 4, DOWN: 6 },
        directionInfo: ['LOW;LMC', 'ADM'],
        stationsUp: ['ADM', 'EXC', 'HUH', 'MKK', 'KOT', 'TAW', 'SHT', 'FOT', 'RAC', 'UNI', 'TAP', 'TWO', 'FAN', 'SHS', 'LOW', 'LMC'],
        branches: {
            LOW: ['ADM', 'EXC', 'HUH', 'MKK', 'KOT', 'TAW', 'SHT', 'FOT', 'UNI', 'TAP', 'TWO', 'FAN', 'SHS', 'LOW'],
            LMC: ['ADM', 'EXC', 'HUH', 'MKK', 'KOT', 'TAW', 'SHT', 'FOT', 'UNI', 'TAP', 'TWO', 'FAN', 'SHS', 'LMC'],
            LOW_RAC: ['ADM', 'EXC', 'HUH', 'MKK', 'KOT', 'TAW', 'SHT', 'RAC', 'UNI', 'TAP', 'TWO', 'FAN', 'SHS', 'LOW'],
            LMC_RAC: ['ADM', 'EXC', 'HUH', 'MKK', 'KOT', 'TAW', 'SHT', 'RAC', 'UNI', 'TAP', 'TWO', 'FAN', 'SHS', 'LMC']
        },
        avgRunSeconds: 150
    }),
    SIL: new Route({
        initials: 'SIL',
        name: '南港島綫|South Island Line',
        color: '#bac429',
        darkText: true,
        carCount: 3,
        directionInfo: ['SOH', 'ADM'],
        stationsUp: ['ADM', 'OCP', 'WCH', 'LET', 'SOH'],
        avgRunSeconds: 115
    }),
    DRL: new Route({
        initials: 'DRL',
        name: '迪士尼綫|Disneyland Resort Line',
        color: '#f173ac',
        darkText: true,
        carCount: 4,
        directionInfo: ['SUN', 'DIS'],
        stationsUp: ['DIS', 'SUN'],
        avgRunSeconds: 210
    })
};

/* Authentic Hong Kong MTR station names and iconic station mosaic colors */
export const StationList = new Map([
    /* Disneyland Resort Line */
    ['DIS', new Station('DIS', '迪士尼|Disneyland Resort', '#115e3b')],

    /* South Island Line */
    ['SOH', new Station('SOH', '海怡半島|South Horizons', '#15803d')],
    ['LET', new Station('LET', '利東|Lei Tung', '#d97706')],
    ['WCH', new Station('WCH', '黃竹坑|Wong Chuk Hang', '#ca8a04')],
    ['OCP', new Station('OCP', '海洋公園|Ocean Park', '#0284c7')],

    /* Tseung Kwan O Line */
    ['NOP', new Station('NOP', '北角|North Point', '#ea580c')],
    ['QUB', new Station('QUB', '鰂魚涌|Quarry Bay', '#0f766e')],
    ['YAT', new Station('YAT', '油塘|Yau Tong', '#ca8a04')],
    ['TIK', new Station('TIK', '調景嶺|Tiu Keng Leng', '#a3a826')],
    ['TKO', new Station('TKO', '將軍澳|Tseung Kwan O', '#dc2626')],
    ['LHP', new Station('LHP', '康城|LOHAS Park', '#6d28d9')],
    ['HAH', new Station('HAH', '坑口|Hang Hau', '#0ea5e9')],
    ['POA', new Station('POA', '寶琳|Po Lam', '#d97706')],

    /* Airport Express & Tung Chung Line */
    ['HOK', new Station('HOK', '香港|Hong Kong', '#334155')],
    ['KOW', new Station('KOW', '九龍|Kowloon', '#b45309')],
    ['OLY', new Station('OLY', '奧運|Olympic', '#0284c7')],
    ['NAC', new Station('NAC', '南昌|Nam Cheong', '#a1a12b')],
    ['LAK', new Station('LAK', '茘景|Lai King', '#dc2626')],
    ['TSY', new Station('TSY', '青衣|Tsing Yi', '#0e7490')],
    ['AIR', new Station('AIR', '機場|Airport', '#374151')],
    ['AWE', new Station('AWE', '博覽館|AsiaWorld–Expo', '#475569')],
    ['SUN', new Station('SUN', '欣澳|Sunny Bay', '#475569')],
    ['TUC', new Station('TUC', '東涌|Tung Chung', '#7e22ce')],

    /* Tuen Ma Line */
    ['TUM', new Station('TUM', '屯門|Tuen Mun', '#0284c7')],
    ['SIH', new Station('SIH', '兆康|Siu Hong', '#0891b2')],
    ['TIS', new Station('TIS', '天水圍|Tin Shui Wai', '#d97706')],
    ['LOP', new Station('LOP', '朗屏|Long Ping', '#db2777')],
    ['YUL', new Station('YUL', '元朗|Yuen Long', '#0f766e')],
    ['KSR', new Station('KSR', '錦上路|Kam Sheung Road', '#92400e')],
    ['TWW', new Station('TWW', '荃灣西|Tsuen Wan West', '#dc2626')],
    ['MEF', new Station('MEF', '美孚|Mei Foo', '#0284c7')],
    ['AUS', new Station('AUS', '柯士甸|Austin', '#b45309')],
    ['ETS', new Station('ETS', '尖東|East Tsim Sha Tsui', '#ca8a04')],
    ['HUH', new Station('HUH', '紅磡|Hung Hom', '#be123c')],
    ['HOM', new Station('HOM', '何文田|Ho Man Tin', '#65a30d')],
    ['TKW', new Station('TKW', '土瓜灣|To Kwa Wan', '#0284c7')],
    ['SUW', new Station('SUW', '宋皇臺|Sung Wong Toi', '#ca8a04')],
    ['KAT', new Station('KAT', '啟德|Kai Tak', '#ea580c')],
    ['DIH', new Station('DIH', '鑽石山|Diamond Hill', '#1e293b')],
    ['HIK', new Station('HIK', '顯徑|Hin Keng', '#15803d')],
    ['TAW', new Station('TAW', '大圍|Tai Wai', '#1d4ed8')],
    ['CKT', new Station('CKT', '車公廟|Che Kung Temple', '#b45309')],
    ['STW', new Station('STW', '沙田圍|Sha Tin Wai', '#be185d')],
    ['CIO', new Station('CIO', '第一城|City One', '#d97706')],
    ['SHM', new Station('SHM', '石門|Shek Mun', '#ca8a04')],
    ['TSH', new Station('TSH', '大水坑|Tai Shui Hang', '#0284c7')],
    ['HEO', new Station('HEO', '恆安|Heng On', '#0284c7')],
    ['MOS', new Station('MOS', '馬鞍山|Ma On Shan', '#7e22ce')],
    ['WKS', new Station('WKS', '烏溪沙|Wu Kai Sha', '#991b1b')],

    /* East Rail Line */
    ['EXC', new Station('EXC', '會展|Exhibition Centre', '#0d9488')],
    ['MKK', new Station('MKK', '旺角東|Mong Kok East', '#15803d')],
    ['KOT', new Station('KOT', '九龍塘|Kowloon Tong', '#0284c7')],
    ['SHT', new Station('SHT', '沙田|Sha Tin', '#7e22ce')],
    ['FOT', new Station('FOT', '火炭|Fo Tan', '#ea580c')],
    ['RAC', new Station('RAC', '馬場|Racecourse', '#15803d')],
    ['UNI', new Station('UNI', '大學|University', '#0284c7')],
    ['TAP', new Station('TAP', '大埔墟|Tai Po Market', '#7e22ce')],
    ['TWO', new Station('TWO', '太和|Tai Wo', '#ca8a04')],
    ['FAN', new Station('FAN', '粉嶺|Fanling', '#16a34a')],
    ['SHS', new Station('SHS', '上水|Sheung Shui', '#d97706')],
    ['LOW', new Station('LOW', '羅湖|Lo Wu', '#dc2626')],
    ['LMC', new Station('LMC', '落馬洲|Lok Ma Chau', '#0d9488')],

    /* Kwun Tong Line */
    ['WHA', new Station('WHA', '黃埔|Whampoa', '#0284c7')],
    ['YMT', new Station('YMT', '油麻地|Yau Ma Tei', '#475569')],
    ['MOK', new Station('MOK', '旺角|Mong Kok', '#b91c1c')],
    ['PRE', new Station('PRE', '太子|Prince Edward', '#7e22ce')],
    ['SKM', new Station('SKM', '石硤尾|Shek Kip Mei', '#15803d')],
    ['LOF', new Station('LOF', '樂富|Lok Fu', '#15803d')],
    ['WTS', new Station('WTS', '黃大仙|Wong Tai Sin', '#ca8a04')],
    ['CHH', new Station('CHH', '彩虹|Choi Hung', '#1d4ed8')],
    ['KOB', new Station('KOB', '九龍灣|Kowloon Bay', '#b91c1c')],
    ['NTK', new Station('NTK', '牛頭角|Ngau Tau Kok', '#16a34a')],
    ['KWT', new Station('KWT', '觀塘|Kwun Tong', '#334155')],
    ['LAT', new Station('LAT', '藍田|Lam Tin', '#1d4ed8')],

    /* Tsuen Wan Line */
    ['TSW', new Station('TSW', '荃灣|Tsuen Wan', '#b91c1c')],
    ['TWH', new Station('TWH', '大窩口|Tai Wo Hau', '#15803d')],
    ['KWH', new Station('KWH', '葵興|Kwai Hing', '#ca8a04')],
    ['KWF', new Station('KWF', '葵芳|Kwai Fong', '#15803d')],
    ['LCK', new Station('LCK', '茘枝角|Lai Chi Kok', '#ea580c')],
    ['CSW', new Station('CSW', '長沙灣|Cheung Sha Wan', '#d97706')],
    ['SSP', new Station('SSP', '深水埗|Sham Shui Po', '#0f766e')],
    ['JOR', new Station('JOR', '佐敦|Jordan', '#15803d')],
    ['TST', new Station('TST', '尖沙咀|Tsim Sha Tsui', '#1e293b')],
    ['ADM', new Station('ADM', '金鐘|Admiralty', '#1d4ed8')],
    ['CEN', new Station('CEN', '中環|Central', '#b91c1c')],

    /* Island Line */
    ['KET', new Station('KET', '堅尼地城|Kennedy Town', '#0284c7')],
    ['HKU', new Station('HKU', '香港大學|HKU', '#65a30d')],
    ['SYP', new Station('SYP', '西營盤|Sai Ying Pun', '#7e22ce')],
    ['SHW', new Station('SHW', '上環|Sheung Wan', '#b45309')],
    ['WAC', new Station('WAC', '灣仔|Wan Chai', '#65a30d')],
    ['CAB', new Station('CAB', '銅鑼灣|Causeway Bay', '#7c2d12')],
    ['TIH', new Station('TIH', '天后|Tin Hau', '#ea580c')],
    ['FOH', new Station('FOH', '炮台山|Fortress Hill', '#15803d')],
    ['TAK', new Station('TAK', '太古|Tai Koo', '#b91c1c')],
    ['SWH', new Station('SWH', '西灣河|Sai Wan Ho', '#d97706')],
    ['SKW', new Station('SKW', '筲箕灣|Shau Kei Wan', '#1d4ed8')],
    ['HFC', new Station('HFC', '杏花邨|Heng Fa Chuen', '#dc2626')],
    ['CHW', new Station('CHW', '柴灣|Chai Wan', '#15803d')]
]);

/* Interchange lines at each station (including out-of-station walkway links like CEN<->HOK, TST<->ETS) */
export const STATION_INTERCHANGES = {
    CEN: [
        { line: 'TWL', sta: 'CEN' },
        { line: 'ISL', sta: 'CEN' },
        { line: 'TCL', sta: 'HOK', walk: true },
        { line: 'AEL', sta: 'HOK', walk: true }
    ],
    HOK: [
        { line: 'TCL', sta: 'HOK' },
        { line: 'AEL', sta: 'HOK' },
        { line: 'TWL', sta: 'CEN', walk: true },
        { line: 'ISL', sta: 'CEN', walk: true }
    ],
    ADM: [
        { line: 'TWL', sta: 'ADM' },
        { line: 'ISL', sta: 'ADM' },
        { line: 'SIL', sta: 'ADM' },
        { line: 'EAL', sta: 'ADM' }
    ],
    TST: [
        { line: 'TWL', sta: 'TST' },
        { line: 'TML', sta: 'ETS', walk: true }
    ],
    ETS: [
        { line: 'TML', sta: 'ETS' },
        { line: 'TWL', sta: 'TST', walk: true }
    ],
    YMT: [
        { line: 'TWL', sta: 'YMT' },
        { line: 'KTL', sta: 'YMT' }
    ],
    MOK: [
        { line: 'TWL', sta: 'MOK' },
        { line: 'KTL', sta: 'MOK' }
    ],
    PRE: [
        { line: 'TWL', sta: 'PRE' },
        { line: 'KTL', sta: 'PRE' }
    ],
    MEF: [
        { line: 'TWL', sta: 'MEF' },
        { line: 'TML', sta: 'MEF' }
    ],
    LAK: [
        { line: 'TWL', sta: 'LAK' },
        { line: 'TCL', sta: 'LAK' }
    ],
    KOT: [
        { line: 'KTL', sta: 'KOT' },
        { line: 'EAL', sta: 'KOT' }
    ],
    DIH: [
        { line: 'KTL', sta: 'DIH' },
        { line: 'TML', sta: 'DIH' }
    ],
    YAT: [
        { line: 'KTL', sta: 'YAT' },
        { line: 'TKL', sta: 'YAT' }
    ],
    TIK: [
        { line: 'KTL', sta: 'TIK' },
        { line: 'TKL', sta: 'TIK' }
    ],
    HOM: [
        { line: 'KTL', sta: 'HOM' },
        { line: 'TML', sta: 'HOM' }
    ],
    NOP: [
        { line: 'ISL', sta: 'NOP' },
        { line: 'TKL', sta: 'NOP' }
    ],
    QUB: [
        { line: 'ISL', sta: 'QUB' },
        { line: 'TKL', sta: 'QUB' }
    ],
    NAC: [
        { line: 'TCL', sta: 'NAC' },
        { line: 'TML', sta: 'NAC' }
    ],
    KOW: [
        { line: 'TCL', sta: 'KOW' },
        { line: 'AEL', sta: 'KOW' }
    ],
    TSY: [
        { line: 'TCL', sta: 'TSY' },
        { line: 'AEL', sta: 'TSY' }
    ],
    SUN: [
        { line: 'TCL', sta: 'SUN' },
        { line: 'DRL', sta: 'SUN' }
    ],
    HUH: [
        { line: 'EAL', sta: 'HUH' },
        { line: 'TML', sta: 'HUH' }
    ],
    TAW: [
        { line: 'EAL', sta: 'TAW' },
        { line: 'TML', sta: 'TAW' }
    ],
    TUM: [{ line: 'TML', sta: 'TUM' }, { line: 'LRT', sta: '295', isLRT: true, lrtRoutes: ['505', '507', '751'] }],
    SIH: [{ line: 'TML', sta: 'SIH' }, { line: 'LRT', sta: '100', isLRT: true, lrtRoutes: ['505', '610', '614', '614P', '615', '615P', '751'] }],
    TIS: [{ line: 'TML', sta: 'TIS' }, { line: 'LRT', sta: '430', isLRT: true, lrtRoutes: ['705', '706', '751', '751P'] }],
    YUL: [{ line: 'TML', sta: 'YUL' }, { line: 'LRT', sta: '600', isLRT: true, lrtRoutes: ['610', '614', '615', '761P'] }]
};

/*
 * Authentic HK MTR door opening side lookup (verified against Wikipedia platform layouts,
 * hkrail.fandom.com/wiki/報站系統 & 側式月台/側式疊式月台, and real R-Train LCD footage).
 * Default fallback is 'RIGHT' (standard left-hand-running island platform).
 * Note: TML ex-Ma On Shan Line section (WKS -> SUW) uses RIGHT-hand running, switching at TKW
 * to LEFT-hand running (HOM -> TUM), so island platforms in WKS..SUW open LEFT and side platforms open RIGHT.
 */
const DOOR_SIDE_OVERRIDES = {
    KTL: {
        WHA: { UP: 'LEFT', DOWN: 'LEFT' },
        YMT: { UP: 'LEFT', DOWN: 'LEFT' },
        MOK: { UP: 'LEFT', DOWN: 'RIGHT' },
        PRE: { UP: 'LEFT', DOWN: 'RIGHT' },
        YAT: { UP: 'RIGHT', DOWN: 'LEFT' },
        TIK: { UP: 'LEFT', DOWN: 'LEFT' },
        KOB: { UP: 'RIGHT', DOWN: 'RIGHT' },
        KWT: { UP: 'RIGHT', DOWN: 'RIGHT' }
    },
    TWL: {
        CEN: { UP: 'RIGHT', DOWN: 'RIGHT' },
        ADM: { UP: 'RIGHT', DOWN: 'LEFT' },
        MOK: { UP: 'RIGHT', DOWN: 'LEFT' },
        PRE: { UP: 'RIGHT', DOWN: 'LEFT' },
        LAK: { UP: 'LEFT', DOWN: 'RIGHT' },
        KWF: { UP: 'LEFT', DOWN: 'LEFT' },
        KWH: { UP: 'LEFT', DOWN: 'LEFT' },
        TSW: { UP: 'LEFT', DOWN: 'LEFT' }
    },
    ISL: {
        KET: { UP: 'LEFT', DOWN: 'LEFT' },
        SHW: { UP: 'LEFT', DOWN: 'LEFT' },
        CEN: { UP: 'LEFT', DOWN: 'RIGHT' },
        ADM: { UP: 'LEFT', DOWN: 'RIGHT' },
        WAC: { UP: 'RIGHT', DOWN: 'LEFT' },
        CAB: { UP: 'LEFT', DOWN: 'RIGHT' },
        TIH: { UP: 'LEFT', DOWN: 'LEFT' },
        FOH: { UP: 'RIGHT', DOWN: 'RIGHT' },
        NOP: { UP: 'RIGHT', DOWN: 'LEFT' },
        QUB: { UP: 'RIGHT', DOWN: 'RIGHT' },
        SWH: { UP: 'LEFT', DOWN: 'RIGHT' },
        HFC: { UP: 'LEFT', DOWN: 'LEFT' }
    },
    TKL: {
        NOP: { UP: 'RIGHT', DOWN: 'RIGHT' },
        QUB: { UP: 'RIGHT', DOWN: 'RIGHT' },
        YAT: { UP: 'LEFT', DOWN: 'RIGHT' },
        TIK: { UP: 'RIGHT', DOWN: 'RIGHT' },
        HAH: { UP: 'LEFT', DOWN: 'LEFT' },
        POA: { UP: 'LEFT', DOWN: 'LEFT' },
        LHP: { UP: 'RIGHT', DOWN: 'RIGHT' }
    },
    TCL: {
        HOK: { UP: 'RIGHT', DOWN: 'RIGHT' },
        KOW: { UP: 'RIGHT', DOWN: 'RIGHT' },
        OLY: { UP: 'LEFT', DOWN: 'LEFT' },
        NAC: { UP: 'LEFT', DOWN: 'LEFT' },
        LAK: { UP: 'RIGHT', DOWN: 'LEFT' },
        TSY: { UP: 'RIGHT', DOWN: 'LEFT' },
        SUN: { UP: 'LEFT', DOWN: 'LEFT' }
    },
    AEL: {
        HOK: { UP: 'LEFT', DOWN: 'LEFT' },
        KOW: { UP: 'LEFT', DOWN: 'LEFT' },
        TSY: { UP: 'LEFT', DOWN: 'RIGHT' },
        AIR: { UP: 'BOTH', DOWN: 'LEFT' },
        AWE: { UP: 'LEFT', DOWN: 'LEFT' }
    },
    EAL: {
        ADM: { UP: 'RIGHT', DOWN: 'RIGHT' },
        EXC: { UP: 'RIGHT', DOWN: 'LEFT' },
        HUH: { UP: 'RIGHT', DOWN: 'RIGHT' },
        MKK: { UP: 'LEFT', DOWN: 'LEFT' },
        KOT: { UP: 'LEFT', DOWN: 'LEFT' },
        TAW: { UP: 'LEFT', DOWN: 'LEFT' },
        SHT: { UP: 'LEFT', DOWN: 'LEFT' },
        FOT: { UP: 'RIGHT', DOWN: 'RIGHT' },
        RAC: { UP: 'RIGHT', DOWN: 'RIGHT' },
        UNI: { UP: 'LEFT', DOWN: 'LEFT' },
        TAP: { UP: 'RIGHT', DOWN: 'RIGHT' },
        TWO: { UP: 'LEFT', DOWN: 'LEFT' },
        FAN: { UP: 'LEFT', DOWN: 'LEFT' },
        SHS: { UP: 'LEFT', DOWN: 'LEFT' },
        LOW: { UP: 'BOTH', DOWN: 'BOTH' },
        LMC: { UP: 'RIGHT', DOWN: 'RIGHT' }
    },
    TML: {
        // Right-hand running section (WKS -> SUW): islands open LEFT, side platforms open RIGHT
        WKS: { UP: 'LEFT', DOWN: 'LEFT' },
        MOS: { UP: 'LEFT', DOWN: 'LEFT' },
        HEO: { UP: 'LEFT', DOWN: 'LEFT' },
        TSH: { UP: 'LEFT', DOWN: 'LEFT' },
        SHM: { UP: 'LEFT', DOWN: 'LEFT' },
        CIO: { UP: 'LEFT', DOWN: 'LEFT' },
        STW: { UP: 'LEFT', DOWN: 'LEFT' },
        CKT: { UP: 'RIGHT', DOWN: 'RIGHT' },
        TAW: { UP: 'RIGHT', DOWN: 'RIGHT' },
        HIK: { UP: 'RIGHT', DOWN: 'RIGHT' },
        DIH: { UP: 'LEFT', DOWN: 'LEFT' },
        KAT: { UP: 'LEFT', DOWN: 'LEFT' },
        SUW: { UP: 'LEFT', DOWN: 'LEFT' },
        // Running-direction transition at To Kwa Wan (stacked side platforms)
        TKW: { UP: 'LEFT', DOWN: 'RIGHT' },
        // Left-hand running section (HOM -> TUM): side platforms open LEFT, islands default RIGHT
        HOM: { UP: 'RIGHT', DOWN: 'RIGHT' },
        HUH: { UP: 'RIGHT', DOWN: 'RIGHT' },
        NAC: { UP: 'LEFT', DOWN: 'LEFT' },
        MEF: { UP: 'LEFT', DOWN: 'LEFT' },
        TWW: { UP: 'LEFT', DOWN: 'LEFT' }
    },
    SIL: {
        ADM: { UP: 'RIGHT', DOWN: 'RIGHT' },
        OCP: { UP: 'LEFT', DOWN: 'LEFT' },
        WCH: { UP: 'RIGHT', DOWN: 'RIGHT' },
        LET: { UP: 'RIGHT', DOWN: 'RIGHT' },
        SOH: { UP: 'RIGHT', DOWN: 'RIGHT' }
    },
    DRL: {
        SUN: { UP: 'RIGHT', DOWN: 'LEFT' },
        DIS: { UP: 'LEFT', DOWN: 'LEFT' }
    }
};

export function getDoorSide(routeCode, stationCode, direction) {
    const custom = DOOR_SIDE_OVERRIDES[routeCode]?.[stationCode]?.[direction];
    return custom || 'RIGHT';
}

/*
 * Official HK MTR Gap Black Spots & Mind-the-Gap approaching announcement stations
 * Verified against hkrail.fandom.com/wiki/空隙黑點 and real R-Train LCD video frames:
 * - KTL: MOK, KWT, plus PRE (DOWN towards Whampoa)
 * - TWL: ADM, TST, MOK, PRE, LAK
 * - ISL: ADM, WAC, CAB
 * - TKL: HAH, plus TIK (DOWN towards North Point)
 * - SIL: ADM, OCP
 * - EAL: MKK, KOT, TAW, SHT, UNI, LOW (MKK/KOT/UNI/LOW are the 4 major gap + platform-level-difference stations)
 * - TML: TSH
 */
export const GAP_BLACK_SPOTS = {
    KTL: { ALL: ['MOK', 'KWT'], DOWN: ['PRE'] },
    TWL: { ALL: ['ADM', 'TST', 'MOK', 'PRE', 'LAK'] },
    ISL: { ALL: ['ADM', 'WAC', 'CAB'] },
    TKL: { ALL: ['HAH'], DOWN: ['TIK'] },
    SIL: { ALL: ['ADM', 'OCP'] },
    EAL: { ALL: ['MKK', 'KOT', 'TAW', 'SHT', 'UNI', 'LOW'] },
    TML: { ALL: ['TSH'] }
};

export const EAL_LEVEL_DIFF_STATIONS = new Set(['MKK', 'KOT', 'UNI', 'LOW']);

export function isGapBlackSpot(routeCode, direction, stationCode) {
    const entry = GAP_BLACK_SPOTS[routeCode];
    if (!entry || !stationCode) return false;
    if (entry.ALL?.includes(stationCode)) return true;
    if (entry[direction]?.includes(stationCode)) return true;
    return false;
}

export function isStandardTerminus(routeCode, direction, destCode) {
    const route = getRoute(routeCode);
    if (!route || !destCode) return true;
    const dirStr = direction === 'DOWN' ? route.directionInfo[1] : route.directionInfo[0];
    const standardDests = (dirStr || '').split(';').filter(Boolean);
    return standardDests.includes(destCode);
}

/* Official HK MTR in-train safety, courtesy, route-specific & operational messages
 * Verified verbatim against MTR R-Train / Q-Train LCDs, official PA recordings,
 * hkrail.fandom.com/wiki/報站系統, hkrail.fandom.com/wiki/空隙黑點, and mtr.com.hk */
export const TRAIN_SPECIAL_MESSAGES = [
    {
        id: 'NONE',
        zh: '',
        en: '',
        tone: 'none'
    },
    {
        id: 'DOOR_CLOSING',
        zh: '請勿靠近車門',
        en: 'Please stand back from the train doors',
        tone: 'amber'
    },
    {
        id: 'MIND_GAP',
        zh: '請小心月台空隙',
        en: 'Please mind the gap',
        tone: 'amber'
    },
    {
        id: 'MIND_GAP_LEVEL',
        zh: '請小心空隙，並留意車廂與月台地面的高低',
        en: 'Please mind the gap and be aware of the difference in levels between the train and the platform',
        tone: 'amber'
    },
    {
        id: 'HOLD_HANDRAIL',
        zh: '請緊握扶手',
        en: 'Please hold the handrail',
        tone: 'blue'
    },
    {
        id: 'MOVE_INSIDE',
        zh: '乘客請盡量行入車廂中間，多謝合作',
        en: 'Please move into the centre of the train. Thank you.',
        tone: 'blue'
    },
    {
        id: 'ALIGHT_FIRST',
        zh: '請先讓乘客落車',
        en: 'Please let passengers exit first',
        tone: 'blue'
    },
    {
        id: 'PRIORITY_SEAT',
        zh: '請讓座予長者或有需要人士，多謝合作',
        en: 'Please offer your seat to the elderly or those in need. Thank you.',
        tone: 'blue'
    },
    {
        id: 'NO_EATING',
        zh: '入閘後及車廂內嚴禁飲食',
        en: 'Eating or drinking is not allowed on trains or in the paid areas of stations',
        tone: 'blue'
    },
    {
        id: 'DO_NOT_LEAN',
        zh: '請勿倚靠車門及扶手',
        en: 'Please do not lean against the train doors or handrails',
        tone: 'blue'
    },
    {
        id: 'LOWER_VOLUME',
        zh: '請調低說話及手提電話的聲量',
        en: 'Please lower your voice and mobile phone volume',
        tone: 'blue'
    },
    {
        id: 'FIRST_CLASS',
        zh: '頭等車廂 — 進入前須於頭等核准器拍卡確認或持有效頭等車票',
        en: 'First Class — Please validate your card at the First Class Processor or hold a valid First Class ticket before entering',
        tone: 'amber'
    },
    {
        id: 'EAL_VIA_RAC',
        zh: '本班列車將途經馬場，不停火炭。往火炭的乘客，請轉乘其他列車',
        en: 'This train will travel via Racecourse and will not stop at Fo Tan. Passengers for Fo Tan, please change trains.',
        tone: 'amber'
    },
    {
        id: 'EAL_BORDER_BRANCH',
        zh: '往羅湖或落馬洲的乘客，請留意本班列車的終點站，如有需要請在上水轉車',
        en: 'Passengers going to Lo Wu or Lok Ma Chau, should check the destination of this train and if necessary change trains at Sheung Shui',
        tone: 'amber'
    },
    {
        id: 'TRANSFER_LHP',
        zh: '本班列車以寶琳為終點站。往康城的乘客，請在將軍澳站轉車',
        en: 'This train will stop service at Po Lam. Passengers for LOHAS Park should change trains at Tseung Kwan O.',
        tone: 'amber'
    },
    {
        id: 'TRANSFER_POA',
        zh: '本班列車以康城為終點站。往坑口或寶琳的乘客，請在將軍澳站轉車',
        en: 'This train will stop service at LOHAS Park. Passengers for Hang Hau or Po Lam should change trains at Tseung Kwan O.',
        tone: 'amber'
    },
    {
        id: 'KTL_SHORT_HOM',
        zh: '本班列車以何文田為終點站。往黃埔的乘客，請在何文田站轉乘下一班車',
        en: 'This train will stop service at Ho Man Tin. Passengers for Whampoa should change to the next train at Ho Man Tin.',
        tone: 'amber'
    },
    {
        id: 'NOT_IN_SERVICE',
        zh: '本班列車不會載客，請等候下一班車',
        en: 'This train will not carry passengers. Please wait for the next train.',
        tone: 'amber'
    },
    {
        id: 'TERMINATING',
        zh: '本班列車以此站為終點站，請所有乘客落車',
        en: 'This train terminates here. Please exit from the train.',
        tone: 'amber'
    },
    {
        id: 'SERVICE_DELAY',
        zh: '列車服務受阻，行車時間預計需要額外時間，不便之處，敬請原諒',
        en: 'Train service is disrupted. Please allow extra travelling time. We apologise for the inconvenience.',
        tone: 'amber'
    },
    {
        id: 'EMERGENCY',
        zh: '緊急事故 — 請保持鎮定並聽從職員指示',
        en: 'Emergency — Please remain calm and follow staff instructions',
        tone: 'red'
    }
];

export function getRoute(initials) {
    return RouteList[initials] ?? RouteList.KTL;
}

export function getStation(initials) {
    return StationList.get(initials) ?? null;
}

export function getInterchanges(routeCode, stationCode) {
    const list = STATION_INTERCHANGES[stationCode] ?? [];
    return list.filter(item => item.line !== routeCode);
}

/*
 * Authentic HK MTR directional interchange prompt rules for shared multi-station corridors:
 * - Static DRM route maps still show all physical interchange stems via getInterchanges().
 * - Active arrival prompts, approaching bars, and live interchange boards follow MTR's real
 *   directional cross-platform guidance (specifying target direction or suppressing redundant stations).
 */
export const DIRECTIONAL_INTERCHANGE_RULES = {
    TWL: {
        UP: {
            ADM: { ISL: { suppress: true } },
            YMT: { KTL: { targetDir: 'DOWN', towardsZh: '往黃埔', towardsEn: 'To Whampoa', crossPlatform: false } },
            MOK: { KTL: { targetDir: 'UP', towardsZh: '往調景嶺', towardsEn: 'To Tiu Keng Leng', crossPlatform: true } },
            PRE: { KTL: { suppress: true } }
        },
        DOWN: {
            PRE: { KTL: { targetDir: 'UP', towardsZh: '往調景嶺', towardsEn: 'To Tiu Keng Leng', crossPlatform: true } },
            MOK: { KTL: { targetDir: 'DOWN', towardsZh: '往黃埔', towardsEn: 'To Whampoa', crossPlatform: true } },
            YMT: { KTL: { suppress: true } },
            ADM: { ISL: { targetDir: 'UP', towardsZh: '往柴灣', towardsEn: 'To Chai Wan', crossPlatform: true } },
            CEN: { ISL: { targetDir: 'DOWN', towardsZh: '往堅尼地城', towardsEn: 'To Kennedy Town', crossPlatform: true } }
        }
    },
    KTL: {
        UP: {
            YMT: { TWL: { targetDir: 'DOWN', towardsZh: '往中環', towardsEn: 'To Central', crossPlatform: false } },
            MOK: { TWL: { targetDir: 'UP', towardsZh: '往荃灣', towardsEn: 'To Tsuen Wan', crossPlatform: true } },
            PRE: { TWL: { suppress: true } },
            YAT: { TKL: { targetDir: 'DOWN', towardsZh: '往北角', towardsEn: 'To North Point', crossPlatform: true } },
            TIK: { TKL: { targetDir: 'UP', towardsZh: '往寶琳／康城', towardsEn: 'To Po Lam / LOHAS Park', crossPlatform: true } }
        },
        DOWN: {
            YAT: { TKL: { suppress: true } },
            PRE: { TWL: { targetDir: 'UP', towardsZh: '往荃灣', towardsEn: 'To Tsuen Wan', crossPlatform: true } },
            MOK: { TWL: { targetDir: 'DOWN', towardsZh: '往中環', towardsEn: 'To Central', crossPlatform: true } },
            YMT: { TWL: { suppress: true } }
        }
    },
    ISL: {
        UP: {
            CEN: { TWL: { targetDir: 'UP', towardsZh: '往荃灣', towardsEn: 'To Tsuen Wan', crossPlatform: true } },
            ADM: { TWL: { suppress: true } },
            NOP: { TKL: { targetDir: 'UP', towardsZh: '往寶琳／康城', towardsEn: 'To Po Lam / LOHAS Park', crossPlatform: true } },
            QUB: { TKL: { suppress: true } }
        },
        DOWN: {
            QUB: { TKL: { targetDir: 'UP', towardsZh: '往寶琳／康城', towardsEn: 'To Po Lam / LOHAS Park', crossPlatform: false } },
            NOP: { TKL: { suppress: true } },
            ADM: { TWL: { targetDir: 'UP', towardsZh: '往荃灣', towardsEn: 'To Tsuen Wan', crossPlatform: true } },
            CEN: { TWL: { suppress: true } }
        }
    },
    TKL: {
        UP: {
            YAT: { KTL: { targetDir: 'DOWN', towardsZh: '往黃埔', towardsEn: 'To Whampoa', crossPlatform: true } },
            TIK: { KTL: { suppress: true } }
        },
        DOWN: {
            TIK: { KTL: { targetDir: 'DOWN', towardsZh: '往黃埔', towardsEn: 'To Whampoa', crossPlatform: true } },
            YAT: { KTL: { suppress: true } },
            QUB: { ISL: { targetDir: 'UP', towardsZh: '往柴灣', towardsEn: 'To Chai Wan', crossPlatform: false } },
            NOP: { ISL: { targetDir: 'DOWN', towardsZh: '往堅尼地城', towardsEn: 'To Kennedy Town', crossPlatform: true } }
        }
    }
};

export function getDirectionalInterchanges(routeCode, direction, stationCode) {
    const base = getInterchanges(routeCode, stationCode);
    const rules = DIRECTIONAL_INTERCHANGE_RULES[routeCode]?.[direction]?.[stationCode];
    if (!rules) return base;

    const result = [];
    for (const item of base) {
        const rule = rules[item.line];
        if (rule?.suppress) continue;
        result.push(rule ? { ...item, ...rule } : item);
    }
    return result;
}

/* Real-world HK MTR inter-station travel times (seconds, undirected pair key "A-B") */
const SEGMENT_DURATION_OVERRIDES = {
    'ADM-TST': 155,
    'ADM-EXC': 115,
    'EXC-HUH': 195,
    'HUH-MKK': 170,
    'MKK-KOT': 135,
    'KOT-TAW': 260,
    'TAW-SHT': 115,
    'SHT-FOT': 125,
    'SHT-RAC': 185,
    'FOT-UNI': 225,
    'RAC-UNI': 200,
    'UNI-TAP': 330,
    'TAP-TWO': 120,
    'TWO-FAN': 260,
    'FAN-SHS': 115,
    'SHS-LOW': 250,
    'SHS-LMC': 330,
    'QUB-YAT': 210,
    'YAT-TIK': 135,
    'TIK-TKO': 105,
    'TKO-LHP': 230,
    'HOK-KOW': 170,
    'KOW-OLY': 125,
    'OLY-NAC': 115,
    'NAC-LAK': 160,
    'LAK-TSY': 190,
    'TSY-SUN': 360,
    'SUN-TUC': 340,
    'KOW-TSY': 380,
    'TSY-AIR': 660,
    'AIR-AWE': 165,
    'MEF-TWW': 260,
    'TWW-KSR': 300,
    'KSR-YUL': 215,
    'TAW-HIK': 135,
    'HIK-DIH': 220,
    'ADM-OCP': 240,
    'SUN-DIS': 210,
    'PRE-MOK': 85,
    'MOK-YMT': 90,
    'CEN-ADM': 100
};

export function getSegmentDurationSec(routeCode, fromCode, toCode) {
    if (fromCode && toCode) {
        const direct = SEGMENT_DURATION_OVERRIDES[`${fromCode}-${toCode}`];
        if (direct) return direct;
        const reverse = SEGMENT_DURATION_OVERRIDES[`${toCode}-${fromCode}`];
        if (reverse) return reverse;
    }
    return getRoute(routeCode)?.avgRunSeconds ?? 115;
}

/**
 * Returns the ordered station array for a given route, direction, destination, via-route flag,
 * and optional boarding/origin station (so EAL DOWN from LMC and TKL DOWN from LHP preserve their branch origin).
 * Automatically slices the line to `destCode` when a real train operates as a short-turn service
 * (e.g. EAL terminating at TAP/SHT/FOT/SHS, KTL terminating at HOM/KOB, TKL terminating at TIK/TKO).
 */
export function getStationSequence(routeCode, direction = 'UP', destCode = null, viaRoute = '', originCode = null) {
    const route = getRoute(routeCode);
    let seq = [...route.stationsUp];

    if (routeCode === 'EAL') {
        const isRac = (typeof viaRoute === 'string' && viaRoute.toUpperCase() === 'RAC') || originCode === 'RAC';
        if (direction === 'UP') {
            const branchKey = destCode === 'LMC'
                ? (isRac ? 'LMC_RAC' : 'LMC')
                : (isRac ? 'LOW_RAC' : 'LOW');
            seq = [...route.branches[branchKey]];
        } else {
            const fromLmc = originCode === 'LMC';
            const branchKey = fromLmc
                ? (isRac ? 'LMC_RAC' : 'LMC')
                : (isRac ? 'LOW_RAC' : 'LOW');
            seq = [...route.branches[branchKey]].reverse();
        }
    } else if (routeCode === 'TKL') {
        if (direction === 'UP') {
            seq = destCode === 'LHP' ? [...route.branches.LHP] : [...route.branches.POA];
        } else if (destCode === 'TIK') {
            seq = [...route.branches.TIK];
        } else {
            seq = originCode === 'LHP' ? [...route.branches.LHP].reverse() : [...route.branches.POA].reverse();
        }
    } else if (direction === 'DOWN') {
        seq = [...seq].reverse();
    }

    // Slice to actual short-turn terminus if destCode lies on this line
    if (destCode) {
        const destIdx = seq.indexOf(destCode);
        if (destIdx > 0 && destIdx < seq.length - 1) {
            seq = seq.slice(0, destIdx + 1);
        }
    }

    return seq;
}

/**
 * Returns selectable stations for a given route + direction.
 * Includes both branch origins on EAL DOWN (LOW + LMC) and TKL DOWN (POA + LHP) when no specific branch is locked.
 */
export function getSelectableStations(routeCode, direction = 'UP', branchDest = null) {
    const route = getRoute(routeCode);
    let list;
    if (routeCode === 'EAL') {
        if (direction === 'DOWN' && !branchDest) {
            list = ['LMC', ...[...route.branches.LOW].reverse()];
        } else if (branchDest === 'LMC') {
            list = direction === 'DOWN' ? [...route.branches.LMC].reverse() : [...route.branches.LMC];
        } else {
            list = direction === 'DOWN' ? [...route.branches.LOW].reverse() : [...route.branches.LOW];
        }
    } else if (routeCode === 'TKL') {
        if (direction === 'DOWN' && !branchDest) {
            list = ['LHP', ...[...route.branches.POA].reverse()];
        } else if (branchDest === 'LHP') {
            list = direction === 'DOWN' ? [...route.branches.LHP].reverse() : [...route.branches.LHP];
        } else {
            list = direction === 'DOWN' ? [...route.branches.POA].reverse() : [...route.branches.POA];
        }
    } else {
        list = direction === 'DOWN' ? [...route.stationsUp].reverse() : [...route.stationsUp];
    }

    if (branchDest) {
        const idx = list.indexOf(branchDest);
        if (idx > 0 && idx < list.length - 1) {
            list = list.slice(0, idx + 1);
        }
    }
    return list;
}

export function getDefaultDestForDirection(routeCode, direction = 'UP') {
    const route = getRoute(routeCode);
    const dirStr = direction === 'DOWN' ? route.directionInfo[1] : route.directionInfo[0];
    return (dirStr || '').split(';')[0] || route.stationsUp[route.stationsUp.length - 1];
}
