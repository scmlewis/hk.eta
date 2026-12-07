import type { TransportMode } from '../types/eta';

export interface OperatorMeta {
    mode: TransportMode;
    labelEn: string;
    labelTc: string;
    shortEn: string;
    shortTc: string;
    color: string;
}

export const OPERATOR_ORDER: readonly TransportMode[] = ['MTR', 'LRT', 'BUS', 'KMB', 'CTB', 'GMB', 'NLB'] as const;

export const OPERATORS: Record<TransportMode, OperatorMeta> = {
    MTR: {
        mode: 'MTR',
        labelEn: 'MTR',
        labelTc: '港鐵',
        shortEn: 'MTR',
        shortTc: '港鐵',
        color: 'var(--mtr-color)',
    },
    LRT: {
        mode: 'LRT',
        labelEn: 'Light Rail',
        labelTc: '輕鐵',
        shortEn: 'LRT',
        shortTc: '輕鐵',
        color: 'var(--lrt-color)',
    },
    BUS: {
        mode: 'BUS',
        labelEn: 'MTR Bus',
        labelTc: '港鐵巴士',
        shortEn: 'MTR Bus',
        shortTc: '港鐵巴士',
        color: 'var(--bus-color)',
    },
    KMB: {
        mode: 'KMB',
        labelEn: 'KMB / LWB',
        labelTc: '九巴 / 龍運',
        shortEn: 'KMB',
        shortTc: '九巴',
        color: 'var(--kmb-color)',
    },
    CTB: {
        mode: 'CTB',
        labelEn: 'Citybus',
        labelTc: '城巴',
        shortEn: 'Citybus',
        shortTc: '城巴',
        color: 'var(--ctb-color)',
    },
    GMB: {
        mode: 'GMB',
        labelEn: 'Green Minibus',
        labelTc: '專線小巴',
        shortEn: 'Minibus',
        shortTc: '小巴',
        color: 'var(--gmb-color)',
    },
    NLB: {
        mode: 'NLB',
        labelEn: 'Lantao Bus',
        labelTc: '新大嶼山巴士',
        shortEn: 'NLB',
        shortTc: '嶼巴',
        color: 'var(--nlb-color)',
    },
};

export function getOperatorMeta(mode: TransportMode): OperatorMeta {
    return OPERATORS[mode];
}
