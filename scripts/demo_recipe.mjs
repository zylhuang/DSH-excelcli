/**
 * Deterministic excelcli recipe for the README recording.
 *
 * The workbook starts completely blank. The layout contains formulas and
 * conditional-formatting rules but no data. Every data write and revision is a
 * plain value write; the visible colour changes come from Excel's conditional
 * formatting, not from manual fills.
 */

export const SHEET = 'Q4 Sales'
export const TOTAL_STEPS = 16

const c = (command, args = {}) => ({ command, args })

const setValues = (rangeAddress, values, overwritePolicy) =>
  c('range.set-values', {
    sheetName: SHEET,
    rangeAddress,
    values,
    ...(overwritePolicy === undefined ? {} : { overwritePolicy }),
  })

const setFormat = (rangeAddresses, formatOptions) =>
  c('rangeformat.format', { sheetName: SHEET, rangeAddresses, formatOptions })

export const RENAME = ['sheet', 'rename', '--old-name', 'Sheet', '--new-name', SHEET]

/** Everything needed to build a clean, formula-driven summary shell from blank. */
export const LAYOUT_COMMANDS = [
  c('rangeformat.set-column-width', { sheetName: SHEET, rangeAddress: 'A:A', columnWidth: 17 }),
  c('rangeformat.set-column-width', { sheetName: SHEET, rangeAddress: 'B:H', columnWidth: 13 }),
  c('rangeformat.set-column-width', { sheetName: SHEET, rangeAddress: 'G:G', columnWidth: 14 }),

  ...[
    ['1:2', 34], ['3:3', 27], ['4:4', 9], ['5:5', 34], ['6:11', 36],
    ['12:12', 10], ['13:13', 36], ['14:14', 10], ['15:15', 29], ['16:16', 48],
  ].map(([rangeAddress, rowHeight]) => c('rangeformat.set-row-height', { sheetName: SHEET, rangeAddress, rowHeight })),

  setValues('A1', [['Q4 REGIONAL SALES']]),
  setValues('A3', [['2026 Q4  ·  monthly revenue, growth, targets and completion']]),
  setValues('A5:H5', [['REGION', 'OCT', 'NOV', 'DEC', 'GROWTH', 'TARGET', 'STATUS', 'VS TARGET']]),
  setValues('A6:A11', [['华东'], ['华北'], ['华南'], ['西南'], ['西北'], ['东北']]),
  setValues('E6:E11', [6, 7, 8, 9, 10, 11].map(row => [
    `=IF(OR(B${row}="",D${row}=""),"",IFERROR((D${row}-B${row})/B${row},""))`,
  ])),
  setValues('H6:H11', [6, 7, 8, 9, 10, 11].map(row => [
    `=IF(OR(D${row}="",F${row}=""),"",IFERROR(D${row}/F${row},""))`,
  ])),
  setValues('A13:H13', [[
    'TOTAL',
    '=IF(COUNT(B6:B11)=0,"",SUM(B6:B11))',
    '=IF(COUNT(C6:C11)=0,"",SUM(C6:C11))',
    '=IF(COUNT(D6:D11)=0,"",SUM(D6:D11))',
    '=IF(OR(B13="",D13=""),"",IFERROR((D13-B13)/B13,""))',
    '=IF(COUNT(F6:F11)=0,"",SUM(F6:F11))',
    '=IF(COUNTA(G6:G11)=0,"",COUNTIF(G6:G11,"DONE")&" / "&COUNTA(G6:G11))',
    '=IF(OR(D13="",F13=""),"",IFERROR(D13/F13,""))',
  ]]),
  setValues('A15', [['TOTAL REVENUE']]),
  setValues('C15', [['TOP REGION']]),
  setValues('E15', [['TARGET']]),
  setValues('G15', [['DONE']]),
  setValues('A16', [['=IF(D13="","",D13)']]),
  setValues('C16', [['=IF(COUNT(D6:D11)=0,"",INDEX($A$6:$A$11,MATCH(MAX($D$6:$D$11),$D$6:$D$11,0)))']]),
  setValues('E16', [['=IF(F13="","",F13)']]),
  setValues('G16', [['=IF(COUNTA(G6:G11)=0,"",COUNTIF(G6:G11,"DONE")&" / "&COUNTA(G6:G11))']]),

  c('rangeformat.merge-cells', { sheetName: SHEET, rangeAddress: 'A1:H2' }),
  c('rangeformat.merge-cells', { sheetName: SHEET, rangeAddress: 'A3:H3' }),
  ...['A15:B15', 'C15:D15', 'E15:F15', 'G15:H15', 'A16:B16', 'C16:D16', 'E16:F16', 'G16:H16']
    .map(rangeAddress => c('rangeformat.merge-cells', { sheetName: SHEET, rangeAddress })),

  setFormat(['A1:H2'], {
    fillColor: '#0F172A', fontName: 'Segoe UI', fontSize: 30, bold: true,
    fontColor: '#FFFFFF', horizontalAlignment: 'left', verticalAlignment: 'center', indentLevel: 1,
  }),
  setFormat(['A3:H3'], {
    fillColor: '#0F766E', fontName: 'Segoe UI', fontSize: 12, bold: true,
    fontColor: '#CCFBF1', horizontalAlignment: 'left', verticalAlignment: 'center', indentLevel: 1,
  }),
  setFormat(['A5:H5'], {
    fillColor: '#1E40AF', fontName: 'Segoe UI', fontSize: 13, bold: true,
    fontColor: '#FFFFFF', horizontalAlignment: 'center', verticalAlignment: 'center',
  }),
  setFormat(['A6:H11'], {
    fontName: 'Segoe UI', fontSize: 14, fontColor: '#1E293B',
    horizontalAlignment: 'center', verticalAlignment: 'center',
  }),
  setFormat(['A6:A11'], { fillColor: '#E0F2FE', fontSize: 15, bold: true, fontColor: '#0C4A6E' }),
  setFormat(['A13:H13'], {
    fillColor: '#CCFBF1', fontName: 'Segoe UI', fontSize: 14, bold: true,
    fontColor: '#134E4A', horizontalAlignment: 'center', verticalAlignment: 'center',
  }),
  setFormat(['A13'], { fillColor: '#0F766E', fontColor: '#FFFFFF' }),
  setFormat(['A15:H15'], {
    fillColor: '#334155', fontName: 'Segoe UI', fontSize: 11, bold: true,
    fontColor: '#E2E8F0', horizontalAlignment: 'center', verticalAlignment: 'center',
  }),
  setFormat(['A16:H16'], {
    fillColor: '#E2E8F0', fontName: 'Segoe UI', fontSize: 22, bold: true,
    fontColor: '#0F172A', horizontalAlignment: 'center', verticalAlignment: 'center',
  }),
  setFormat(['E6:E11', 'H6:H11', 'E13', 'H13'], { numberFormat: '0%' }),
  setFormat(['A16', 'E16'], { numberFormat: '#,##0' }),
]

/** Conditional formatting only: blanks stay blank until the data arrives. */
export const RULE_COMMANDS = [
  c('conditionalformat.add-rule', {
    sheetName: SHEET, rangeAddress: 'B6:D11', ruleType: 'colorScale',
    colorScaleMinType: 'minimum', colorScaleMinColor: '#F8696B',
    colorScaleMidType: 'percentile', colorScaleMidValue: 50, colorScaleMidColor: '#FFEB84',
    colorScaleMaxType: 'maximum', colorScaleMaxColor: '#63BE7B',
  }),
  c('conditionalformat.add-rule', {
    sheetName: SHEET, rangeAddress: 'H6:H11', ruleType: 'colorScale',
    colorScaleMinType: 'number', colorScaleMinValue: 0.8, colorScaleMinColor: '#F8696B',
    colorScaleMidType: 'number', colorScaleMidValue: 1.0, colorScaleMidColor: '#FFEB84',
    colorScaleMaxType: 'number', colorScaleMaxValue: 1.2, colorScaleMaxColor: '#63BE7B',
  }),
  c('conditionalformat.add-rule', {
    sheetName: SHEET, rangeAddress: 'G6:G11', ruleType: 'cellValue', operatorType: 'equal',
    formula1: 'PENDING', interiorColor: '#FFEB9C', interiorPattern: 1,
    fontColor: '#9C6500', fontBold: true,
  }),
  c('conditionalformat.add-rule', {
    sheetName: SHEET, rangeAddress: 'G6:G11', ruleType: 'cellValue', operatorType: 'equal',
    formula1: 'DONE', interiorColor: '#C6EFCE', interiorPattern: 1,
    fontColor: '#006100', fontBold: true,
  }),
]

export const ROWS = [
  { region: '华东', row: 6, values: [68, 79, 92] },
  { region: '华北', row: 7, values: [55, 63, 71] },
  { region: '华南', row: 8, values: [82, 90, 88] },
  { region: '西南', row: 9, values: [41, 52, 64] },
  { region: '西北', row: 10, values: [33, 45, 58] },
  { region: '东北', row: 11, values: [47, 54, 66] },
]

export const TARGETS_AND_STATUS = [
  [90, 'PENDING'], [75, 'PENDING'], [100, 'PENDING'],
  [70, 'PENDING'], [60, 'PENDING'], [65, 'PENDING'],
]

export const targetCommand = () => setValues('F6:G11', TARGETS_AND_STATUS)
export const reviseDecemberCommand = () => setValues('D8:D9', [[124], [86]], 'allow')
export const completeStatusCommand = () => setValues('G6:G11', ROWS.map(() => ['DONE']), 'allow')
export const readSummaryCommand = () => c('range.get-values', {
  sheetName: SHEET, rangeAddress: 'A13:H16',
})
