/*
 * The borrower's case documents, as the browser sees them: types, labels, file checks and the calls
 * to app/api/cases. Uploading is three steps: ask for a URL, PUT the file straight to storage, then
 * tell the backend it arrived.
 */

export type DocumentType =
  | "APPLICATION"
  | "CREDIT_BUREAU"
  | "ANNUAL_INCOME"
  | "NET_WORTH"
  | "APPRAISAL"
  | "PURCHASE_CONTRACT"
  | "MORTGAGE_STATEMENT"
  | "RENT_SCHEDULE"
  | "CONSTRUCTION_BUDGET"
  | "BUILDER_BIO"
  | "CONSENT"
  | "OTHER";

export type CaseDocument = {
  documentId: string;
  caseId: string;
  type: DocumentType;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: "BORROWER" | "BROKER";
  uploadedAt: string;
  // Set when the file was added to one of the broker's own fields.
  customRequestId: string | null;
};

export type DocumentRequest = { type: DocumentType; required: boolean };

// An upload field the broker named. Its files are stored as OTHER.
export type CustomRequest = { id: string; label: string; required: boolean };

// One thing asked from the borrower on the documents page: a default type or a custom field.
export type DocumentStep = {
  // The type, or the custom field id.
  key: string;
  type: DocumentType;
  customRequestId: string | null;
  label: string;
  description: string;
  required: boolean;
};

export type CaseDocuments = {
  caseId: string;
  caseName: string;
  consentUploaded: boolean;
  consent: CaseDocument | null;
  requests: DocumentRequest[];
  customRequests: CustomRequest[];
  documents: CaseDocument[];
};

export const DOCUMENT_INFO: Record<DocumentType, { label: string; description: string }> = {
  APPLICATION: {
    label: "Mortgage application",
    description: "Your filled-in application form. It tells the lender who is applying and what you are asking for.",
  },
  CREDIT_BUREAU: {
    label: "Credit report",
    description: "A recent report from a credit bureau such as Equifax or TransUnion. It shows how you have handled debt.",
  },
  ANNUAL_INCOME: {
    label: "T1 or Notice of Assessment",
    description: "Your latest T1 tax return or the Notice of Assessment (NOA) from the CRA. We read your total income from line 15000.",
  },
  NET_WORTH: {
    label: "Net worth statement",
    description: "A summary of what you own and what you owe, with bank or investment statements if you have them.",
  },
  APPRAISAL: {
    label: "Property appraisal",
    description: "An appraiser's report on what the property is worth.",
  },
  PURCHASE_CONTRACT: {
    label: "Purchase contract",
    description: "The signed agreement to buy the property, with any amendments.",
  },
  MORTGAGE_STATEMENT: {
    label: "Existing mortgage statement",
    description: "The latest statement or commitment letter for each mortgage on the property, showing the lender and balance.",
  },
  RENT_SCHEDULE: {
    label: "Rent schedule or lease",
    description: "A rent roll, monthly lease statement or lease agreement showing the tenants and the monthly rent.",
  },
  CONSTRUCTION_BUDGET: {
    label: "Construction budget",
    description: "The cost summary, quantity surveyor's budget or builder's quote for the project.",
  },
  BUILDER_BIO: {
    label: "Builder's project history",
    description: "The builder's bio or CV with the projects they have completed.",
  },
  CONSENT: {
    label: "Signed consent",
    description: "Your signature allowing us to assess your application.",
  },
  OTHER: {
    label: "Other documents",
    description: "Anything else you think helps your application, or that your broker asked for.",
  },
};

const ALLOWED_TYPES = ["application/pdf", "image/png", "image/jpeg"];
export const FILE_ACCEPT = ALLOWED_TYPES.join(",");
export const FILE_HINT = "PDF, PNG or JPEG, up to 20 MB";
const MAX_BYTES = 20 * 1024 * 1024;

export class DocumentError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = "") {
    super(message);
    this.name = "DocumentError";
    this.status = status;
    this.code = code;
  }
}

// Why this file can't be uploaded, or null when it can.
export function checkFile(file: File) {
  if (!ALLOWED_TYPES.includes(file.type)) return "Only PDF, PNG or JPEG files can be uploaded.";
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_BYTES) return "This file is larger than 20 MB.";
  return null;
}

export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function documentsPath(caseId: string) {
  return "/api/cases/" + encodeURIComponent(caseId) + "/documents";
}

export async function requestJson(path: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new DocumentError("Couldn't reach the server. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = data?.error?.message ?? "Something went wrong. Please try again.";
    throw new DocumentError(message, response.status, data?.error?.code ?? "");
  }
  return data;
}

export async function loadCaseDocuments(caseId: string): Promise<CaseDocuments> {
  return requestJson(documentsPath(caseId));
}

// XMLHttpRequest, because fetch can't report upload progress.
function putFile(url: string, file: File, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const failed = new DocumentError("The upload didn't go through. Check your connection and try again.");
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", file.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(failed);
    };
    request.onerror = () => reject(failed);
    request.onabort = () => reject(failed);
    request.send(file);
  });
}

export async function uploadDocument(
  caseId: string,
  type: DocumentType,
  file: File,
  onProgress: (percent: number) => void,
  customRequestId: string | null = null,
): Promise<CaseDocument> {
  const details = { type, filename: file.name, mimeType: file.type, sizeBytes: file.size };
  // The backend only takes customRequestId when there is one.
  const body = customRequestId ? { ...details, customRequestId } : details;
  const started = await requestJson(documentsPath(caseId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  await putFile(started.uploadUrl, file, onProgress);
  const completePath = documentsPath(caseId) + "/" + encodeURIComponent(started.documentId) + "/complete";
  return requestJson(completePath, { method: "POST" });
}
