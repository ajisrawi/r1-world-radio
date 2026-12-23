// ISO 3166-1 codes grouped the way people browse. A country may sit in two
// groups (Egypt is in both Middle East and Africa) so it is found either way.
const REGIONS = [
  ['Middle East', 'AE BH CY EG IL IQ IR JO KW LB OM PS QA SA SY TR YE'],
  ['Africa', 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW'],
  ['Asia', 'AF AM AZ BD BN BT CN GE HK ID IN IO JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN'],
  ['Europe', 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK'],
  ['North America & Caribbean', 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI'],
  ['South America', 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE'],
  ['Oceania & Antarctica', 'AQ AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TF TK TO TV VU WF WS'],
].map(([name, codes]) => ({ name, codes: codes.split(' ') }));

const NAME_OVERRIDES = { PS: 'Palestine', HK: 'Hong Kong', MO: 'Macao', MM: 'Myanmar', CD: 'DR Congo', CG: 'Congo' };
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code) => NAME_OVERRIDES[code] || regionNames.of(code) || code;

const byName = (a, b) => countryName(a).localeCompare(countryName(b), 'en');
REGIONS.forEach((r) => r.codes.sort(byName));
const ALL_CODES = [...new Set(REGIONS.flatMap((r) => r.codes))].sort(byName);
