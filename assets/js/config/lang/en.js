const LANG = {
    intro: {
        welcome: 'MTR In-Train PIDS Simulator',
        description_1: 'Simulates Hong Kong MTR R-Train & Q-Train overhead Dynamic Route Map (DRM) & arrival displays — lock onto a real live train and ride with it station by station.',
        description_2: 'Pick a line, direction, boarding station, and live train on the right (or below on mobile), then tap "Board & Follow!".',
        description_3: 'Tap the top bar anytime to switch trains or settings. Hover/tap bottom edge for quick controls (←/→ step, R return trip, 1-4 views, B bezel).',
        languages: 'Language',
        language: {
            zh: '简体中文',
            en: 'English'
        },
        disclaimer: 'This project is not affiliated with MTR Corporation Limited. Styled after OliviaR13/mtr-pids-zh-cn.',
        sources: 'Live data: mtr-paxload-proxy.oliviar.workers.dev · data.gov.hk',
        oss: 'Reference: mtr-pids-zh-cn'
    },
    settings: {
        title: 'Train Follower Settings',
        sections: {
            train: {
                title: 'Board & Follow',
                mode: {
                    name: 'Operation Mode',
                    live: 'Follow Live Train',
                    sim: 'Journey Simulation'
                },
                route: 'Line',
                direction: {
                    name: 'Direction',
                    to: 'Towards {dir}'
                },
                branch: {
                    name: 'Branch Terminus (Sim)',
                    auto: 'Default Mainline'
                },
                station: 'Boarding Station',
                pick_train: 'Select Live Train to Board',
                refresh_trains: 'Refresh',
                loading_trains: 'Fetching live trains at this station…',
                no_trains: 'No live trains reported right now; will wait for departure',
                plat_label: 'Plat {p}',
                to_dest: 'To {dest}',
                arriving_now: 'Arriving',
                departing_now: 'Departing',
                eta_min: '{m} min',
                car_number: 'Current Car',
                car_item: 'Car {n}',
                car_first_class: 'Car {n} (First Class)',
                mounted_side: {
                    name: 'Display Mounted Side (Exit-side prompt)',
                    left: 'Above Left Door',
                    right: 'Above Right Door'
                },
                sim_speed: {
                    name: 'Simulation Speed',
                    x1: '1x Normal',
                    x2: '2x Fast',
                    x4: '4x Quick Demo'
                }
            },
            display: {
                title: 'Display',
                view: {
                    name: 'Display Mode',
                    AUTO: 'Auto Cycle (DRM / Car Load / Arrival)',
                    DRM: 'Dynamic Route Map Only',
                    NEXT_STATION: 'Arrival & Mind the Gap Only',
                    INTERCHANGE: 'Live Interchange Connections Only',
                    PAX_LOAD: 'Live Car Loading Only'
                },
                map_style: {
                    name: 'Route Map Layout',
                    SMART: 'Smart Focus (Zoomed)',
                    FULL: 'Full Line Overview'
                },
                adhoc: {
                    name: 'Special Notice',
                    NONE: 'None',
                    DOOR_CLOSING: 'Please stand back from the train doors',
                    MIND_GAP: 'Please mind the gap',
                    MIND_GAP_LEVEL: 'Mind the gap & level difference',
                    HOLD_HANDRAIL: 'Please hold the handrail',
                    MOVE_INSIDE: 'Please move into the centre of the train',
                    ALIGHT_FIRST: 'Please let passengers exit first',
                    PRIORITY_SEAT: 'Offer your seat to elderly / those in need',
                    NO_EATING: 'Eating or drinking is not allowed',
                    DO_NOT_LEAN: 'Do not lean against train doors / handrails',
                    LOWER_VOLUME: 'Lower your voice and phone volume',
                    FIRST_CLASS: 'EAL First Class validation reminder',
                    EAL_VIA_RAC: 'EAL via Racecourse (not stopping at Fo Tan)',
                    EAL_BORDER_BRANCH: 'EAL Lo Wu / Lok Ma Chau branch (Sheung Shui)',
                    TRANSFER_LHP: 'TKL terminates at Po Lam (LOHAS Park change at TKO)',
                    TRANSFER_POA: 'TKL terminates at LOHAS Park (Po Lam change at TKO)',
                    KTL_SHORT_HOM: 'KTL terminates at Ho Man Tin (Whampoa next train)',
                    NOT_IN_SERVICE: 'This train will not carry passengers',
                    TERMINATING: 'This train terminates here',
                    SERVICE_DELAY: 'Train service is disrupted',
                    EMERGENCY: 'Emergency'
                },
                cabin_bezel: 'Overhead Train-Door Bezel Frame',
                interchange_eta: 'Show Live Interchange Next Trains',
                route_header: 'Line-Colored Top Bar',
                weather: 'Show Hong Kong Weather',
                keep_screen_on: 'Keep Screen On'
            },
            generic: {
                fullscreen: {
                    entered: 'Exit Fullscreen',
                    exited: 'Fullscreen'
                },
                start_live: 'Board & Follow!',
                start_sim: 'Start Simulation!'
            }
        }
    },
    data: {
        routes: {
            TWL: 'Tsuen Wan Line',
            KTL: 'Kwun Tong Line',
            ISL: 'Island Line',
            TKL: 'Tseung Kwan O Line',
            TCL: 'Tung Chung Line',
            AEL: 'Airport Express',
            TML: 'Tuen Ma Line',
            EAL: 'East Rail Line',
            SIL: 'South Island Line',
            DRL: 'Disneyland Resort Line'
        },
        stations: {
            DIS: 'Disneyland Resort',
            SOH: 'South Horizons', LET: 'Lei Tung', WCH: 'Wong Chuk Hang', OCP: 'Ocean Park',
            NOP: 'North Point', QUB: 'Quarry Bay', YAT: 'Yau Tong', TIK: 'Tiu Keng Leng', TKO: 'Tseung Kwan O', LHP: 'LOHAS Park', HAH: 'Hang Hau', POA: 'Po Lam',
            HOK: 'Hong Kong', KOW: 'Kowloon', OLY: 'Olympic', NAC: 'Nam Cheong', LAK: 'Lai King', TSY: 'Tsing Yi', AIR: 'Airport', AWE: 'AsiaWorld-Expo', SUN: 'Sunny Bay', TUC: 'Tung Chung',
            TUM: 'Tuen Mun', SIH: 'Siu Hong', TIS: 'Tin Shui Wai', LOP: 'Long Ping', YUL: 'Yuen Long', KSR: 'Kam Sheung Road', TWW: 'Tsuen Wan West', MEF: 'Mei Foo', AUS: 'Austin', ETS: 'East Tsim Sha Tsui',
            HUH: 'Hung Hom', HOM: 'Ho Man Tin', TKW: 'To Kwa Wan', SUW: 'Sung Wong Toi', KAT: 'Kai Tak', DIH: 'Diamond Hill', HIK: 'Hin Keng', TAW: 'Tai Wai', CKT: 'Che Kung Temple', STW: 'Sha Tin Wai',
            CIO: 'City One', SHM: 'Shek Mun', TSH: 'Tai Shui Hang', HEO: 'Heng On', MOS: 'Ma On Shan', WKS: 'Wu Kai Sha',
            EXC: 'Exhibition Centre', MKK: 'Mong Kok East', KOT: 'Kowloon Tong', SHT: 'Sha Tin', FOT: 'Fo Tan', RAC: 'Racecourse', UNI: 'University', TAP: 'Tai Po Market', TWO: 'Tai Wo', FAN: 'Fanling',
            SHS: 'Sheung Shui', LOW: 'Lo Wu', LMC: 'Lok Ma Chau',
            WHA: 'Whampoa', YMT: 'Yau Ma Tei', MOK: 'Mong Kok', PRE: 'Prince Edward', SKM: 'Shek Kip Mei', LOF: 'Lok Fu', WTS: 'Wong Tai Sin', CHH: 'Choi Hung', KOB: 'Kowloon Bay',
            NTK: 'Ngau Tau Kok', KWT: 'Kwun Tong', LAT: 'Lam Tin',
            TSW: 'Tsuen Wan', TWH: 'Tai Wo Hau', KWH: 'Kwai Hing', KWF: 'Kwai Fong', LCK: 'Lai Chi Kok', CSW: 'Cheung Sha Wan', SSP: 'Sham Shui Po', JOR: 'Jordan', TST: 'Tsim Sha Tsui',
            ADM: 'Admiralty', CEN: 'Central',
            KET: 'Kennedy Town', HKU: 'HKU', SYP: 'Sai Ying Pun', SHW: 'Sheung Wan', WAC: 'Wan Chai', CAB: 'Causeway Bay', TIH: 'Tin Hau', FOH: 'Fortress Hill', TAK: 'Tai Koo',
            SWH: 'Sai Wan Ho', SKW: 'Shau Kei Wan', HFC: 'Heng Fa Chuen', CHW: 'Chai Wan'
        }
    }
};

export default LANG;
