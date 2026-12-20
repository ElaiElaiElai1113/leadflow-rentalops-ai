// Bound to a dedicated demo spreadsheet with a Leads tab.
// Required script properties: SECRET, SHEET_ID. Never accept real tenant details.
function doPost(event) {
  const json = data => ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON)
  const props = PropertiesService.getScriptProperties()
  const body = JSON.parse(event.postData.contents)
  const profile = {
  "MR": {
    "tenant": "Mia Reyes",
    "email": "mia.reyes@example.com"
  },
  "JL": {
    "tenant": "Jon Lim",
    "email": "jon.lim@example.com"
  },
  "LF": {
    "tenant": "Lara Flores",
    "email": "lara.flores@example.com"
  },
  "AT": {
    "tenant": "Ana Tan",
    "email": "ana.tan@example.com"
  },
  "NC": {
    "tenant": "Nico Cruz",
    "email": "nico.cruz@example.com"
  },
  "KO": {
    "tenant": "Kira Ong",
    "email": "kira.ong@example.com"
  },
  "RY": {
    "tenant": "Rafi Yu",
    "email": "rafi.yu@example.com"
  },
  "BT": {
    "tenant": "Bea Torres",
    "email": "bea.torres@example.com"
  },
  "EG": {
    "tenant": "Eli Garcia",
    "email": "eli.garcia@example.com"
  },
  "ID": {
    "tenant": "Isa Dizon",
    "email": "isa.dizon@example.com"
  },
  "KL": {
    "tenant": "Kai Lee",
    "email": "kai.lee@example.com"
  },
  "TS": {
    "tenant": "Theo Sy",
    "email": "theo.sy@example.com"
  }
}[body.contact || "MR"]
  const homes = Number(body.home_id)
  if (!body.secret || body.secret !== props.getProperty('SECRET') ||
      !Number.isInteger(homes) || homes < 1 || homes > 12 ||
      !profile || body.email !== profile.email || body.tenant !== profile.tenant) {
    return json({error: 'Invalid demo request'})
  }
  const lock = LockService.getScriptLock()
  lock.waitLock(5000)
  try {
    const sheet = SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getSheetByName('Leads')
    const reference = 'LEAD-' + String(homes).padStart(3, '0') + '-' + (body.contact || 'MR')
    const existing = sheet.getDataRange().getValues().some(row => row[0] === reference)
    if (!existing) {
      sheet.appendRow([reference, homes, body.tenant, body.email])
      SpreadsheetApp.flush()
    }
    return json({reference, existing})
  } finally {
    lock.releaseLock()
  }
}
