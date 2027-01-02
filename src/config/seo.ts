export const SITE_URL = 'https://scmlewis.github.io/hk.eta/';
export const SITE_NAME = 'HK.ETA';

export const DEFAULT_SEO = {
  en: {
    title: 'HK.ETA — Hong Kong Real-Time Transit Arrival Times',
    description:
      'Live arrival times for Hong Kong MTR, Light Rail, MTR Bus, KMB, Citybus, Green Minibus, and New Lantao Bus. Fast, privacy-first PWA with favorites and nearby routes.',
  },
  tc: {
    title: 'HK.ETA — 香港實時交通到站時間',
    description:
      '實時查看香港港鐵、輕鐵、港鐵巴士、九巴 / 龍運、城巴、專線小巴及新大嶼山巴士到站時間。快速、私隱優先的手機網頁應用。',
  },
} as const;

export const TAB_SEO: Record<string, { en: { title: string; description: string }; tc: { title: string; description: string } }> = {
  TRANSIT: {
    en: {
      title: 'Hong Kong Transit Routes — Live Arrival Times | HK.ETA',
      description: 'Browse and search Hong Kong MTR, Light Rail, Bus (KMB, Citybus, NLB, MTR Bus), and Green Minibus live arrival times.',
    },
    tc: {
      title: '香港交通路線 — 實時到站時間 | HK.ETA',
      description: '瀏覽及搜尋香港港鐵、輕鐵、巴士（九巴、城巴、嶼巴、港鐵巴士）及專線小巴實時到站時間。',
    },
  },
  PLAN: {
    en: {
      title: 'Journey Planner — Direct KMB, Citybus & MTR Routes | HK.ETA',
      description: 'Plan direct Hong Kong journeys across KMB, Citybus, MTR, and walking with live arrival times and Adult Octopus fares.',
    },
    tc: {
      title: '行程規劃 — 九巴、城巴直達及港鐵路線 | HK.ETA',
      description: '規劃香港九巴、城巴直達路線、港鐵及步行行程，即時查看班次及成人八達通車費。',
    },
  },
  NEARBY: {
    en: {
      title: 'Nearby Transit Routes & Stops | HK.ETA',
      description: 'Find the closest MTR, Light Rail, and Bus routes near your location with live arrival countdowns.',
    },
    tc: {
      title: '附近車站及路線 | HK.ETA',
      description: '尋找你附近的港鐵、輕鐵及巴士路線，即時顯示到站時間。',
    },
  },
  MTR: {
    en: {
      title: 'MTR Stations — Live Arrival Times | HK.ETA',
      description: 'Browse all MTR stations and check live arrival times for Hong Kong\'s Mass Transit Railway.',
    },
    tc: {
      title: '港鐵車站 — 實時到站時間 | HK.ETA',
      description: '瀏覽所有港鐵車站，實時查看列車到站時間。',
    },
  },
  LRT: {
    en: {
      title: 'Light Rail Stations — Live Arrival Times | HK.ETA',
      description: 'Check Light Rail arrival times for the Northwest New Territories network.',
    },
    tc: {
      title: '輕鐵車站 — 實時到站時間 | HK.ETA',
      description: '查看輕鐵到站時間，覆蓋西北區輕鐵網絡。',
    },
  },
  BUS: {
    en: {
      title: 'MTR Bus Routes — Live Arrival Times | HK.ETA',
      description: 'View MTR Bus route schedules and live arrival times.',
    },
    tc: {
      title: '港鐵巴士路線 — 實時到站時間 | HK.ETA',
      description: '查看港鐵巴士路線班次及實時到站時間。',
    },
  },
  KMB: {
    en: {
      title: 'KMB & LWB Bus Routes — Live Arrival Times | HK.ETA',
      description: 'Browse KMB and Long Win Bus routes and check live arrival times across Hong Kong.',
    },
    tc: {
      title: '九巴 / 龍運路線 — 實時到站時間 | HK.ETA',
      description: '瀏覽九巴及龍運巴士路線，實時查看全港各站到站時間。',
    },
  },
  CTB: {
    en: {
      title: 'Citybus Routes — Live Arrival Times | HK.ETA',
      description: 'Browse Citybus routes and check live arrival times across Hong Kong Island, Kowloon, and Airport.',
    },
    tc: {
      title: '城巴路線 — 實時到站時間 | HK.ETA',
      description: '瀏覽城巴路線，實時查看港島、九龍及機場各站到站時間。',
    },
  },
  GMB: {
    en: {
      title: 'Green Minibus Routes — Live Arrival Times | HK.ETA',
      description: 'Browse Hong Kong Green Minibus routes across Hong Kong Island, Kowloon, and New Territories.',
    },
    tc: {
      title: '專線小巴路線 — 實時到站時間 | HK.ETA',
      description: '瀏覽港島、九龍及新界專線小巴路線及實時到站時間。',
    },
  },
  NLB: {
    en: {
      title: 'New Lantao Bus Routes — Live Arrival Times | HK.ETA',
      description: 'Browse New Lantao Bus (NLB) routes and check live arrival times across Lantau Island and Shenzhen Bay.',
    },
    tc: {
      title: '新大嶼山巴士路線 — 實時到站時間 | HK.ETA',
      description: '瀏覽新大嶼山巴士（嶼巴）路線及實時到站時間。',
    },
  },
  FAV: {
    en: {
      title: 'Favorite Stops — Live Arrival Times | HK.ETA',
      description: 'Quickly access live arrival countdowns for your saved MTR, Light Rail, Bus, and Minibus stops.',
    },
    tc: {
      title: '收藏車站 — 實時到站時間 | HK.ETA',
      description: '快速查看你收藏的港鐵、輕鐵、巴士及專線小巴實時到站時間。',
    },
  },
  SETTINGS: {
    en: {
      title: 'Settings & About | HK.ETA',
      description: 'Customize HK.ETA settings and learn more about the app.',
    },
    tc: {
      title: '設定與關於 | HK.ETA',
      description: '自訂 HK.ETA 設定及了解更多關於此應用程式的資訊。',
    },
  },
};
