/**
 * Official FIA 3-letter F1 driver abbreviations (covers 2024–2027 grid & reserves).
 * ESPN's racing/f1 endpoint omits `athlete.abbreviation`, returning `shortName` like
 * "M. Verstappen" or `displayName` like "Max Verstappen".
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

  // Strip accents for clean matching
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
  return (letters.slice(0, 3) || 'DRV')
}

const GP_SHORT_MAP: Array<[RegExp, string]> = [
  [/australian/i, 'AUS GP'],
  [/chinese/i, 'CHN GP'],
  [/japanese/i, 'JPN GP'],
  [/bahrain/i, 'BHR GP'],
  [/saudi/i, 'SAU GP'],
  [/miami/i, 'MIA GP'],
  [/emilia|imola/i, 'IMO GP'],
  [/monaco/i, 'MON GP'],
  [/spanish|spain|madrid|barcelona/i, 'ESP GP'],
  [/canadian|canada/i, 'CAN GP'],
  [/austrian|austria/i, 'AUT GP'],
  [/british|great britain|silverstone/i, 'GBR GP'],
  [/belgian|belgium/i, 'BEL GP'],
  [/hungarian|hungary/i, 'HUN GP'],
  [/dutch|netherlands/i, 'NED GP'],
  [/italian|italy|monza/i, 'ITA GP'],
  [/azerbaijan|baku/i, 'AZE GP'],
  [/singapore/i, 'SIN GP'],
  [/united states|austin/i, 'USA GP'],
  [/mexico|mexican/i, 'MEX GP'],
  [/sao paulo|brazil/i, 'BRA GP'],
  [/las vegas/i, 'LV GP'],
  [/qatar/i, 'QAT GP'],
  [/abu dhabi/i, 'ABU GP'],
]

export function toShortGpName(fullName: string): string {
  for (const [pattern, short] of GP_SHORT_MAP) {
    if (pattern.test(fullName)) return short
  }
  const cleaned = fullName
    .replace(/Formula\s*1/gi, '')
    .replace(/Grand Prix/gi, 'GP')
    .replace(/\b(Qatar Airways|Heineken|Etihad Airways|Aramco|Rolex|Pirelli|Lenovo|AWS|MSC Cruises|Crypto\.com|Gulf Air|STC|Louis Vuitton|Tag Heuer|Moet|Moët)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 14) || 'F1 GP'
}

export function normalizeSessionCode(raw?: string): string {
  const s = (raw ?? '').trim().toUpperCase()
  if (!s) return 'RACE'
  if (s === 'QUAL' || s.startsWith('QUAL')) return 'QUAL'
  if (s === 'SQ' || s.includes('SPRINT QUAL') || s.includes('SHOOTOUT')) return 'SQ'
  if (s === 'SPRINT' || s === 'SR') return 'SPR'
  if (s === 'RACE') return 'RACE'
  if (s.startsWith('FP') || s.startsWith('P1') || s.startsWith('P2') || s.startsWith('P3')) {
    return s.startsWith('FP') ? s.slice(0, 3) : `FP${s.slice(1, 2)}`
  }
  return s.slice(0, 5)
}
