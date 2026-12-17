export interface CapacityPack {
  id: string;
  contributions: number;
  priceZMW: number;
  label: string;
  popular?: boolean;
}

export const CAPACITY_PACKS: CapacityPack[] = [
  { id: 'pack-200', contributions: 200, priceZMW: 40, label: '+200 Photos (K40)' },
  { id: 'pack-500', contributions: 500, priceZMW: 75, label: '+500 Photos (K75)', popular: true },
  { id: 'pack-1000', contributions: 1000, priceZMW: 130, label: '+1,000 Photos (K130)' },
  { id: 'pack-2500', contributions: 2500, priceZMW: 250, label: '+2,500 Photos (K250)' },
];
