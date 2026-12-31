/**
 * Official FIA 3-letter F1 driver abbreviations (strictly kept as 3-letter English codes per user preference),
 * paired with Simplified Chinese Grand Prix and session names.
 */
const DRIVER_SURNAME_TO_FIA: Record<string, string> = {
  verstappen: 'VER',
  norris: 'NOR',
  piastri: 'PIA',
  leclerc: 'LEC',
  hamilton: 'HAM',
  russell: 'RUS',
  antonelli: 'ANT',
  alonso: 'ALO',
  stroll: 'STR',
  sainz: 'SAI',
  albon: 'ALB',
  gasly: 'GAS',
  colapinto: 'COL',
  doohan: 'DOO',
  ocon: 'OCO',
  bearman: 'BEA',
  lawson: 'LAW',
  tsunoda: 'TSU',
  hadjar: 'HAD',
  lindblad: 'LIN',
  hulkenberg: 'HUL',
  hülkenberg: 'HUL',
  bortoleto: 'BOR',
  bottas: 'BOT',
  perez: 'PER',
  pérez: 'PER',
  zhou: 'ZHO',
  magnussen: 'MAG',
  ricciardo: 'RIC',
  sargeant: 'SAR',
  drugovich: 'DRU',
  browning: 'BRO',
  aron: 'ARO',
  crawford: 'CRA',
  martins: 'MAR',
  pourchaire: 'POU',
  vest: 'VES',
  vesti: 'VES',
  schumacher: 'MSC',
  de_vries: 'DEV',
  vries: 'DEV',
  o_ward: 'OWA',
  oward: 'OWA',
  herta: 'HER',
}

export function toF1DriverCode(athlete?: {
  abbreviation?: string | null
  shortName?: string | null
  displayName?: string | null
  fullName?: string | null
}): string {
  if (!athlete) return 'DRV'
  const direct = (athlete.abbreviation ?? '').trim().toUpperCase()
  if (direct.length === 3) return direct

  const rawName = (athlete.displayName || athlete.fullName || athlete.shortName || '').trim()
  if (!rawName) return 'DRV'

  const normalized = rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z\s'-]/g, ' ')
    .trim()

  const parts = normalized.split(/\s+/).filter(Boolean)
  const last = (parts[parts.length - 1] ?? normalized).toLowerCase().replace(/['-]/g, '')

  if (DRIVER_SURNAME_TO_FIA[last]) {
    return DRIVER_SURNAME_TO_FIA[last]
  }
  if (parts.length >= 2) {
    const lastTwo = `${parts[parts.length - 2]}_${parts[parts.length - 1]}`.toLowerCase()
    if (DRIVER_SURNAME_TO_FIA[lastTwo]) {
      return DRIVER_SURNAME_TO_FIA[lastTwo]
    }
  }
  const letters = last.replace(/[^a-z]/g, '').toUpperCase()
  return letters.slice(0, 3) || 'DRV'
}

const GP_ZH_MAP: Array<[RegExp, string]> = [
  [/australian/i, '澳大利亚站'],
  [/chinese/i, '中国站'],
  [/japanese/i, '日本站'],
  [/bahrain/i, '巴林站'],
  [/saudi/i, '沙特站'],
  [/miami/i, '迈阿密站'],
  [/emilia|imola/i, '伊莫拉站'],
  [/monaco/i, '摩纳哥站'],
  [/spanish|spain|madrid|barcelona/i, '西班牙站'],
  [/canadian|canada/i, '加拿大站'],
  [/austrian|austria/i, '奥地利站'],
  [/british|great britain|silverstone/i, '英国站'],
  [/belgian|belgium/i, '比利时站'],
  [/hungarian|hungary/i, '匈牙利站'],
  [/dutch|netherlands/i, '荷兰站'],
  [/italian|italy|monza/i, '意大利站'],
  [/azerbaijan|baku/i, '阿塞拜疆站'],
  [/singapore/i, '新加坡站'],
  [/united states|austin/i, '美国站'],
  [/mexico|mexican/i, '墨西哥站'],
  [/sao paulo|brazil/i, '巴西站'],
  [/las vegas/i, '拉斯维加斯站'],
  [/qatar/i, '卡塔尔站'],
  [/abu dhabi/i, '阿布扎比站'],
]

export function toShortGpName(fullName: string): string {
  for (const [pattern, zh] of GP_ZH_MAP) {
    if (pattern.test(fullName)) return zh
  }
  const cleaned = fullName
    .replace(/Formula\s*1/gi, '')
    .replace(/Grand Prix/gi, '大奖赛')
    .replace(
      /\b(Qatar Airways|Heineken|Etihad Airways|Aramco|Rolex|Pirelli|Lenovo|AWS|MSC Cruises|Crypto\.com|Gulf Air|STC|Louis Vuitton|Tag Heuer|Moet|Moët)\b/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 10) || 'F1大奖赛'
}

export function normalizeSessionCode(raw?: string): string {
  const s = (raw ?? '').trim().toUpperCase()
  if (!s) return '正赛'
  if (s === 'QUAL' || s.startsWith('QUAL')) return '排位赛'
  if (s === 'SQ' || s.includes('SPRINT QUAL') || s.includes('SHOOTOUT')) return '冲刺排位'
  if (s === 'SPRINT' || s === 'SR') return '冲刺赛'
  if (s === 'RACE') return '正赛'
  if (s === 'FP1' || s === 'P1') return '一练'
  if (s === 'FP2' || s === 'P2') return '二练'
  if (s === 'FP3' || s === 'P3') return '三练'
  return s.slice(0, 6)
}
