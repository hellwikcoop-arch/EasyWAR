//! Синтетичні книги для тестів: генеруються в коді, у репозиторій файлів не додаємо.

use super::xlsx_patch::{escape_xml, parse_reference};
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

#[derive(Clone, Debug)]
pub enum SynthValue {
    Empty,
    Text(String),
    Number(f64),
    Formula(String, f64),
}

#[derive(Clone, Debug)]
pub struct SynthCell {
    pub reference: String,
    pub value: SynthValue,
    pub style: Option<u32>,
}

impl SynthCell {
    pub fn text(reference: &str, text: &str) -> Self {
        Self {
            reference: reference.into(),
            value: SynthValue::Text(text.into()),
            style: None,
        }
    }
    pub fn number(reference: &str, value: f64) -> Self {
        Self {
            reference: reference.into(),
            value: SynthValue::Number(value),
            style: None,
        }
    }
    /// Дата: серійне число зі стилем 1 (формат `dd.mm.yy`).
    pub fn date(reference: &str, serial: f64) -> Self {
        Self {
            reference: reference.into(),
            value: SynthValue::Number(serial),
            style: Some(1),
        }
    }
    pub fn empty(reference: &str) -> Self {
        Self {
            reference: reference.into(),
            value: SynthValue::Empty,
            style: None,
        }
    }
    pub fn formula(reference: &str, formula: &str, cached: f64) -> Self {
        Self {
            reference: reference.into(),
            value: SynthValue::Formula(formula.into(), cached),
            style: None,
        }
    }
    pub fn styled(mut self, style: u32) -> Self {
        self.style = Some(style);
        self
    }
}

#[derive(Clone, Debug)]
pub struct SynthSheet {
    pub name: &'static str,
    pub cells: Vec<SynthCell>,
    pub merges: Vec<&'static str>,
    pub print_area: Option<&'static str>,
}

fn sheet_xml(sheet: &SynthSheet) -> String {
    let mut cells: Vec<(u32, u32, &SynthCell)> = sheet
        .cells
        .iter()
        .map(|cell| {
            let (row, col) = parse_reference(&cell.reference).expect("адреса");
            (row, col, cell)
        })
        .collect();
    cells.sort_by_key(|(row, col, _)| (*row, *col));
    let mut rows = String::new();
    let mut current = 0;
    for (row, _, cell) in &cells {
        if *row != current {
            if current != 0 {
                rows.push_str("</row>");
            }
            rows.push_str(&format!("<row r=\"{row}\">"));
            current = *row;
        }
        let style = cell
            .style
            .map(|s| format!(" s=\"{s}\""))
            .unwrap_or_default();
        let r = &cell.reference;
        match &cell.value {
            SynthValue::Empty => rows.push_str(&format!("<c r=\"{r}\"{style}/>")),
            SynthValue::Text(text) => rows.push_str(&format!(
                "<c r=\"{r}\"{style} t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>",
                escape_xml(text)
            )),
            SynthValue::Number(value) => {
                rows.push_str(&format!("<c r=\"{r}\"{style}><v>{value}</v></c>"))
            }
            SynthValue::Formula(formula, cached) => rows.push_str(&format!(
                "<c r=\"{r}\"{style}><f>{}</f><v>{cached}</v></c>",
                escape_xml(formula)
            )),
        }
    }
    if current != 0 {
        rows.push_str("</row>");
    }
    let merges = if sheet.merges.is_empty() {
        String::new()
    } else {
        let items: String = sheet
            .merges
            .iter()
            .map(|m| format!("<mergeCell ref=\"{m}\"/>"))
            .collect();
        format!(
            "<mergeCells count=\"{}\">{items}</mergeCells>",
            sheet.merges.len()
        )
    };
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">\
<sheetViews><sheetView workbookViewId=\"0\"><pane xSplit=\"5\" ySplit=\"5\" topLeftCell=\"F6\" state=\"frozen\"/></sheetView></sheetViews>\
<sheetData>{rows}</sheetData>{merges}<pageMargins left=\"0.7\" right=\"0.7\" top=\"0.75\" bottom=\"0.75\" header=\"0.3\" footer=\"0.3\"/>\
<pageSetup paperSize=\"9\" orientation=\"landscape\" r:id=\"rId1\"/></worksheet>"
    )
}

const STYLES: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">\
<numFmts count=\"1\"><numFmt numFmtId=\"164\" formatCode=\"dd\\.mm\\.yy\"/></numFmts>\
<fonts count=\"1\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>\
<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>\
<borders count=\"2\"><border/><border><left style=\"thin\"/><right style=\"thin\"/><top style=\"thin\"/><bottom style=\"thin\"/></border></borders>\
<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>\
<cellXfs count=\"6\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>\
<xf numFmtId=\"164\" fontId=\"0\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyNumberFormat=\"1\" applyBorder=\"1\"/>\
<xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyBorder=\"1\"/>\
<xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyBorder=\"1\"/>\
<xf numFmtId=\"2\" fontId=\"0\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyNumberFormat=\"1\" applyBorder=\"1\"/>\
<xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"1\" xfId=\"0\" applyBorder=\"1\"/></cellXfs>\
<cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>";

/// Книга з кількох аркушів; якщо є формули, додається `calcChain.xml`.
pub fn workbook(sheets: &[SynthSheet]) -> Vec<u8> {
    let has_formulas = sheets.iter().any(|sheet| {
        sheet
            .cells
            .iter()
            .any(|cell| matches!(cell.value, SynthValue::Formula(..)))
    });
    let mut types = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
<Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Default Extension=\"bin\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings\"/>\
<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>\
<Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>",
    );
    let mut sheet_tags = String::new();
    let mut rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
    );
    let mut defined = String::new();
    for (index, sheet) in sheets.iter().enumerate() {
        let n = index + 1;
        types.push_str(&format!(
            "<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"
        ));
        sheet_tags.push_str(&format!(
            "<sheet name=\"{}\" sheetId=\"{n}\" r:id=\"rId{n}\"/>",
            escape_xml(sheet.name)
        ));
        rels.push_str(&format!(
            "<Relationship Id=\"rId{n}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"
        ));
        if let Some(area) = sheet.print_area {
            defined.push_str(&format!(
                "<definedName name=\"_xlnm.Print_Area\" localSheetId=\"{index}\">'{}'!{area}</definedName>",
                escape_xml(sheet.name)
            ));
        }
    }
    let styles_id = sheets.len() + 1;
    rels.push_str(&format!(
        "<Relationship Id=\"rId{styles_id}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>"
    ));
    if has_formulas {
        rels.push_str(&format!(
            "<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain\" Target=\"calcChain.xml\"/>",
            styles_id + 1
        ));
        types.push_str("<Override PartName=\"/xl/calcChain.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml\"/>");
    }
    rels.push_str("</Relationships>");
    types.push_str("</Types>");
    let defined = if defined.is_empty() {
        String::new()
    } else {
        format!("<definedNames>{defined}</definedNames>")
    };
    let workbook = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">\
<bookViews><workbookView/></bookViews><sheets>{sheet_tags}</sheets>{defined}<calcPr calcId=\"191029\"/></workbook>"
    );
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut add = |name: &str, bytes: &[u8]| {
        zip.start_file(name, options).unwrap();
        zip.write_all(bytes).unwrap();
    };
    add("[Content_Types].xml", types.as_bytes());
    add(
        "_rels/.rels",
        b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>",
    );
    add("xl/workbook.xml", workbook.as_bytes());
    add("xl/_rels/workbook.xml.rels", rels.as_bytes());
    add("xl/styles.xml", STYLES.as_bytes());
    for (index, sheet) in sheets.iter().enumerate() {
        let n = index + 1;
        add(
            &format!("xl/worksheets/sheet{n}.xml"),
            sheet_xml(sheet).as_bytes(),
        );
        add(
            &format!("xl/worksheets/_rels/sheet{n}.xml.rels"),
            format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/printerSettings\" Target=\"../printerSettings/printerSettings{n}.bin\"/></Relationships>").as_bytes(),
        );
        add(
            &format!("xl/printerSettings/printerSettings{n}.bin"),
            &[0u8, 1, 2, 3, 250, 251, 252, 253],
        );
    }
    if has_formulas {
        add("xl/calcChain.xml", b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><calcChain xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><c r=\"A1\" i=\"1\"/></calcChain>");
    }
    zip.finish().unwrap().into_inner()
}

/// Шапка синтетичного «Бойового розрахунку» (рядки 1–5, рядок 5 — номери граф).
fn roster_header() -> Vec<SynthCell> {
    let mut cells = vec![
        SynthCell::text("A1", "Бойовий розрахунок (синтетичний)"),
        SynthCell::text("A2", "№ з/п"),
        SynthCell::text("B2", "Посада"),
        SynthCell::text("C2", "Дата призначення"),
        SynthCell::text("D2", "Звання"),
        SynthCell::text("E2", "П.І.Б."),
        SynthCell::text("F2", "Дата народження"),
        SynthCell::text("G2", "Наліт за 2026"),
        SynthCell::text("H2", "Наліт по типах"),
        SynthCell::text("I2", "Підготовка до БД"),
        SynthCell::text("I3", "день"),
        SynthCell::text("K3", "ніч"),
        SynthCell::text("I4", "пму"),
        SynthCell::text("J4", "сму"),
        SynthCell::text("K4", "пму"),
        SynthCell::text("L4", "сму"),
        SynthCell::text("M2", "Стрибки з парашутом"),
    ];
    for (index, col) in [
        "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M",
    ]
    .iter()
    .enumerate()
    {
        cells.push(SynthCell::text(
            &format!("{col}5"),
            &(index + 1).to_string(),
        ));
    }
    cells
}

/// Об'єднання шапки [`roster_header`].
const ROSTER_HEADER_MERGES: [&str; 4] = ["A1:M1", "I2:L2", "I3:J3", "K3:L3"];

/// Аркуш «БР» із шапкою [`roster_header`], тілом `body` і областю друку `print_area`.
fn roster_sheet(
    body: Vec<SynthCell>,
    merges: &[&'static str],
    print_area: &'static str,
) -> SynthSheet {
    let mut cells = roster_header();
    cells.extend(body);
    SynthSheet {
        name: "БР",
        cells,
        merges: ROSTER_HEADER_MERGES.iter().chain(merges).copied().collect(),
        print_area: Some(print_area),
    }
}

/// Синтетичний «Бойовий розрахунок»: 5 рядків шапки, розділи, 2 рядки на особу,
/// «вакант», примітка внизу і прихований блок формул за областю друку.
pub fn roster_workbook() -> Vec<u8> {
    let mut cells = roster_header();
    cells.extend([
        SynthCell::text("A6", "Перший підрозділ"),
        SynthCell::text("A7", "Штурмани"),
        SynthCell::number("A8", 1.0),
        SynthCell::text("B8", "Штурман"),
        SynthCell::date("C8", 44777.0),
        SynthCell::text("D8", "м-р"),
        SynthCell::text("E8", "Тестенко\nІван Іванович"),
        SynthCell::date("F8", 32000.0),
        SynthCell::number("G8", 46.0).styled(2),
        SynthCell::text("H8", "Тип-1 – 10"),
        SynthCell::text("I8", "+"),
        SynthCell::text("J8", " + "),
        SynthCell::empty("K8").styled(2),
        SynthCell::empty("L8").styled(2),
        SynthCell::text("M8", "16.05.26"),
        SynthCell::text("H9", "Тип-2 – 5"),
        SynthCell::number("A10", 2.0),
        SynthCell::text("B10", "Штурман"),
        SynthCell::text("D10", "к-н"),
        SynthCell::text("E10", "Пробний Петро"),
        SynthCell::date("F10", 33000.0),
        SynthCell::number("G10", 30.0).styled(2),
        SynthCell::empty("I10").styled(2),
        SynthCell::text("A12", "Другий підрозділ"),
        SynthCell::text("A13", "Помічники"),
        SynthCell::number("A14", 1.0),
        SynthCell::text("B14", "Пом. ком."),
        SynthCell::text("E14", "вакант"),
        SynthCell::number("A15", 2.0),
        SynthCell::text("B15", "Пом. ком."),
        SynthCell::text("E15", "Тестенко\nІван Іванович"),
        SynthCell::number("G15", 12.0).styled(2),
        SynthCell::text("A17", "Примітка: синтетичні дані"),
        SynthCell::formula("I20", "SUM(I21:I30)", 1.0),
        SynthCell::formula("I21", "LEN(I8)", 1.0),
    ]);
    workbook(&[
        SynthSheet {
            name: "БР",
            cells,
            merges: vec![
                "A1:M1", "I2:L2", "I3:J3", "K3:L3", "A8:A9", "E8:E9", "F8:F9", "A10:A11",
                "E10:E11", "A15:A16", "E15:E16",
            ],
            print_area: Some("$A$1:$M$18"),
        },
        SynthSheet {
            name: "Лист1",
            cells: vec![SynthCell::text("A1", "Гриф (синтетичний)")],
            merges: vec![],
            print_area: None,
        },
    ])
}

/// «Бойовий розрахунок» із номером «17/15» у графі «№» другої особи (ревізія 2 читає
/// її окремим записом; ревізія 1 її губила).
pub fn roster_n_m_workbook() -> Vec<u8> {
    workbook(&[roster_sheet(
        vec![
            SynthCell::text("A6", "Перший підрозділ"),
            SynthCell::text("A7", "Штурмани"),
            SynthCell::number("A8", 1.0),
            SynthCell::text("B8", "Штурман"),
            SynthCell::text("D8", "м-р"),
            SynthCell::text("E8", "Зразковий Захар Захарович"),
            SynthCell::date("F8", 32000.0),
            SynthCell::number("G8", 40.0).styled(2),
            SynthCell::text("A10", "17/15"),
            SynthCell::text("B10", "Штурман"),
            SynthCell::text("D10", "к-н"),
            SynthCell::text("E10", "Умовний Устим Устимович"),
            SynthCell::date("F10", 33000.0),
            SynthCell::number("G10", 20.0).styled(2),
            SynthCell::number("A12", 3.0),
            SynthCell::text("B12", "Штурман"),
            SynthCell::text("D12", "ст. л-т"),
            SynthCell::text("E12", "Вигаданий Віктор Вікторович"),
            SynthCell::number("G12", 15.0).styled(2),
            SynthCell::text("A14", "Примітка: синтетичні дані"),
        ],
        &[
            "A8:A9", "E8:E9", "F8:F9", "A10:A11", "E10:E11", "F10:F11", "A12:A13", "E12:E13",
        ],
        "$A$1:$M$15",
    )])
}

/// «17/15» одразу після однорядкового «вакант»: ревізія 1 приєднувала цю особу до вакансії
/// як її «2-й рядок» (і правка вакансії писала б у чужі клітинки), ревізія 2 читає окремо.
pub fn roster_n_m_after_vacant_workbook() -> Vec<u8> {
    workbook(&[roster_sheet(
        vec![
            SynthCell::text("A6", "Другий підрозділ"),
            SynthCell::text("A7", "Помічники"),
            SynthCell::number("A8", 1.0),
            SynthCell::text("B8", "Пом. ком."),
            SynthCell::text("D8", "к-н"),
            SynthCell::text("E8", "Зразковий Захар Захарович"),
            SynthCell::number("G8", 30.0).styled(2),
            SynthCell::text("H8", "Тип-1 – 4"),
            SynthCell::text("H9", "Тип-2 – 2"),
            SynthCell::number("A10", 2.0),
            SynthCell::text("B10", "Пом. ком."),
            SynthCell::text("E10", "вакант"),
            SynthCell::text("A11", "17/15"),
            SynthCell::text("B11", "Пом. ком."),
            SynthCell::text("D11", "ст. л-т"),
            SynthCell::text("E11", "Умовна Олена Олегівна"),
            SynthCell::number("G11", 25.0).styled(2),
            SynthCell::number("A13", 4.0),
            SynthCell::text("B13", "Пом. ком."),
            SynthCell::text("D13", "л-т"),
            SynthCell::text("E13", "Вигаданий Віктор Вікторович"),
            SynthCell::number("G13", 10.0).styled(2),
            SynthCell::text("A15", "Примітка: синтетичні дані"),
        ],
        &["A8:A9", "E8:E9", "A11:A12", "E11:E12", "A13:A14", "E13:E14"],
        "$A$1:$M$16",
    )])
}

/// Синтетичний «Додаток по ПММ»: ключ (частина, дислокація), повтор ключа, підпис.
pub fn fuel_workbook() -> Vec<u8> {
    workbook(&[
        SynthSheet {
            name: "Лист1",
            cells: vec![
                SynthCell::text("R1", "Гриф (синтетичний)"),
                SynthCell::text("B4", "Стан забезпечення пальним (синтетичний)"),
                SynthCell::text("B5", "Військова частина"),
                SynthCell::text("C5", "Дислокація"),
                SynthCell::text("D5", "Пальне"),
                SynthCell::text("G5", "Наліт"),
                SynthCell::text("D6", "Отримано, т"),
                SynthCell::text("E6", "Використано, кг"),
                SynthCell::text("F6", "Залишок, т"),
                SynthCell::text("G6", "Середній наліт"),
                SynthCell::text("H6", "Загальний наліт"),
                SynthCell::text("B7", "А0001").styled(3),
                SynthCell::text("C7", "Пункт-1").styled(3),
                SynthCell::number("D7", 10.5).styled(4),
                SynthCell::number("E7", 4.25).styled(4),
                SynthCell::number("F7", 6.25).styled(4),
                SynthCell::text("G7", "10:20").styled(3),
                SynthCell::text("B8", "А0002").styled(3),
                SynthCell::text("C8", "Пункт-1").styled(3),
                SynthCell::text("D8", "55т").styled(3),
                SynthCell::empty("E8").styled(4),
                SynthCell::text("B9", "А0003").styled(3),
                SynthCell::text("C9", "Пункт-2").styled(3),
                SynthCell::number("D9", 1.0).styled(4),
                SynthCell::text("B10", "А0003").styled(3),
                SynthCell::text("C10", "Пункт-2").styled(3),
                SynthCell::number("D10", 2.0).styled(4),
                SynthCell::text("B11", "Командир частини (синтетичний підпис)"),
            ],
            merges: vec![
                "B4:H4", "B5:B6", "C5:C6", "D5:F5", "G5:H5", "G7:G8", "H7:H8", "B11:D11",
            ],
            print_area: None,
        },
        SynthSheet {
            name: "Лист2",
            cells: vec![SynthCell::text("A16", "Гриф (синтетичний)")],
            merges: vec!["A16:H24"],
            print_area: None,
        },
    ])
}

/// Синтетичний «Рівень підготовки»: шапка без рядка номерів граф, ПІБ у графі D,
/// 2 рядки на особу, підсумки з формулами.
pub fn training_workbook() -> Vec<u8> {
    workbook(&[training_sheet()])
}

/// Перша особа «Рівня підготовки» з номером «1/2» одразу під шапкою (без рядка номерів
/// граф): ревізія 1 зараховувала цей запис до шапки.
pub fn training_n_m_first_workbook() -> Vec<u8> {
    let mut sheet = training_sheet();
    sheet.cells.retain(|cell| cell.reference != "A8");
    sheet.cells.push(SynthCell::text("A8", "1/2"));
    workbook(&[sheet])
}

/// «Рівень підготовки» зі старими значеннями під об'єднаннями другої особи (A11, D11, F11),
/// як їх лишають старі `.xls`: ревізія 1 читала з них фантомний запис, ревізія 2 ховає їх.
/// Графа F має 2-й рядок у першої особи (F9), тож F11 — прихована адреса поля «F+1».
pub fn training_hidden_workbook() -> Vec<u8> {
    let mut sheet = training_sheet();
    sheet.cells.extend([
        SynthCell::number("F9", 5.0),
        SynthCell::number("A11", 6.0),
        SynthCell::text("D11", "ЗАЛИШКОВИЙ З.З."),
        SynthCell::number("F11", 7.0),
    ]);
    sheet.merges.push("F10:F11");
    workbook(&[sheet])
}

fn training_sheet() -> SynthSheet {
    SynthSheet {
        name: "ТрАЕ",
        cells: vec![
            SynthCell::text("A1", "Досягнутий рівень підготовки (синтетичний)"),
            SynthCell::text("A2", "№ за/сп"),
            SynthCell::text("B2", "Посада"),
            SynthCell::text("C2", "Військове звання"),
            SynthCell::text("D2", "Прізвище та ініціали"),
            SynthCell::text("E2", "Дата народження"),
            SynthCell::text("F2", "наліт у 2026 році"),
            SynthCell::text("G2", "Класність"),
            SynthCell::text("G4", "1 клас"),
            SynthCell::text("H4", "2 клас"),
            SynthCell::number("A8", 1.0),
            SynthCell::text("B8", "Ком."),
            SynthCell::text("D8", "ТЕСТЕНКО І.І."),
            SynthCell::date("E8", 30000.0),
            SynthCell::number("F8", 108.0),
            SynthCell::text("G8", "X"),
            SynthCell::number("A10", 2.0),
            SynthCell::text("D10", "ПРОБНИЙ П.П."),
            SynthCell::number("F10", 20.0),
            SynthCell::text("H10", "X"),
            SynthCell::text("A12", " Підготовлено до початку року"),
            SynthCell::number("G12", 1.0),
            SynthCell::formula("G13", "SUM(G12,1)", 2.0),
            SynthCell::text("A14", "ПРИМІТКА: синтетичні дані"),
        ],
        merges: vec!["G2:H3", "A8:A9", "D8:D9", "A10:A11", "D10:D11"],
        print_area: None,
    }
}
