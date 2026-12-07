export const SITE_URL = 'https://scmlewis.github.io/train.eta/';
export const SITE_NAME = 'Train.ETA';

export const DEFAULT_SEO = {
  en: {
    title: 'Train.ETA — Hong Kong Transit Arrival Times (MTR, LRT, Bus & KMB)',
    description:
      'Live arrival times for Hong Kong MTR, Light Rail, MTR Bus, and KMB / LWB. Fast, mobile-friendly ETA display with favorites and nearby stops.',
  },
  tc: {
    title: 'Train.ETA — 香港實時交通到站時間（港鐵、輕鐵、巴士及九巴）',
    description:
      '實時查看香港港鐵、輕鐵、港鐵巴士及九巴/龍運到站時間。快速、手機友善的到站資訊顯示，支援收藏車站及附近車站。',
  },
} as const;

export const TAB_SEO: Record<string, { en: { title: string; description: string }; tc: { title: string; description: string } }> = {
  TRANSIT: {
    en: {
      title: 'Hong Kong Transit Routes — Live Arrival Times | Train.ETA',
      description: 'Browse and search Hong Kong MTR, Light Rail, MTR Bus, and KMB/LWB live arrival times.',
    },
    tc: {
      title: '香港交通路線 — 實時到站時間 | Train.ETA',
      description: '瀏覽及搜尋香港港鐵、輕鐵、港鐵巴士及九巴/龍運實時到站時間。',
    },
  },
  NEARBY: {
    en: {
      title: 'Nearby Transit Stops | Train.ETA',
      description: 'Find the closest MTR, Light Rail, MTR Bus, and KMB stops near your location.',
    },
    tc: {
      title: '附近車站 | Train.ETA',
      description: '尋找你附近的港鐵、輕鐵、港鐵巴士及九巴車站。',
    },
  },
  MTR: {
    en: {
      title: 'MTR Stations — Live Arrival Times | Train.ETA',
      description: 'Browse all MTR stations and check live arrival times for Hong Kong\'s Mass Transit Railway.',
    },
    tc: {
      title: '港鐵車站 — 實時到站時間 | Train.ETA',
      description: '瀏覽所有港鐵車站，實時查看列車到站時間。',
    },
  },
  LRT: {
    en: {
      title: 'Light Rail Stations — Live Arrival Times | Train.ETA',
      description: 'Check Light Rail arrival times for the Northwest New Territories network.',
    },
    tc: {
      title: '輕鐵車站 — 實時到站時間 | Train.ETA',
      description: '查看輕鐵到站時間，覆蓋西北區輕鐵網絡。',
    },
  },
  BUS: {
    en: {
      title: 'MTR Bus Routes — Live Arrival Times | Train.ETA',
      description: 'View MTR Bus route schedules and live arrival times.',
    },
    tc: {
      title: '港鐵巴士路線 — 實時到站時間 | Train.ETA',
      description: '查看港鐵巴士路線班次及實時到站時間。',
    },
  },
  KMB: {
    en: {
      title: 'KMB & LWB Bus Routes — Live Arrival Times | Train.ETA',
      description: 'Browse KMB and Long Win Bus routes and check live arrival times across Hong Kong.',
    },
    tc: {
      title: '九巴 / 龍運路線 — 實時到站時間 | Train.ETA',
      description: '瀏覽九巴及龍運巴士路線，實時查看全港各站到站時間。',
    },
  },
  CTB: {
    en: {
      title: 'Citybus Routes — Live Arrival Times | Train.ETA',
      description: 'Browse Citybus routes and check live arrival times across Hong Kong Island, Kowloon, and Airport.',
    },
    tc: {
      title: '城巴路線 — 實時到站時間 | Train.ETA',
      description: '瀏覽城巴路線，實時查看港島、九龍及機場各站到站時間。',
    },
  },
  GMB: {
    en: {
      title: 'Green Minibus Routes — Live Arrival Times | Train.ETA',
      description: 'Browse Hong Kong Green Minibus routes across Hong Kong Island, Kowloon, and New Territories.',
    },
    tc: {
      title: '專線小巴路線 — 實時到站時間 | Train.ETA',
      description: '瀏覽港島、九龍及新界專線小巴路線及實時到站時間。',
    },
  },
  NLB: {
    en: {
      title: 'New Lantao Bus Routes — Live Arrival Times | Train.ETA',
      description: 'Browse New Lantao Bus (NLB) routes and check live arrival times across Lantau Island and Shenzhen Bay.',
    },
    tc: {
      title: '新大嶼山巴士路線 — 實時到站時間 | Train.ETA',
      description: '瀏覽新大嶼山巴士（嶼巴）路線及實時到站時間。',
    },
  },
  FAV: {
    en: {
      title: 'Favorite Stations | Train.ETA',
      description: 'Quickly access your saved MTR, Light Rail, MTR Bus, and KMB stops.',
    },
    tc: {
      title: '收藏車站 | Train.ETA',
      description: '快速存取你收藏的港鐵、輕鐵、港鐵巴士及九巴車站。',
    },
  },
  SETTINGS: {
    en: {
      title: 'Settings & About | Train.ETA',
      description: 'Customize Train.ETA settings and learn more about the app.',
    },
    tc: {
      title: '設定與關於 | Train.ETA',
      description: '自訂 Train.ETA 設定及了解更多關於此應用程式的資訊。',
    },
  },
};
