from dataclasses import dataclass
from io import BytesIO
import re
from typing import Any, Dict, List, Optional, Set, Tuple
import unicodedata
import uuid
from zipfile import BadZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils.exceptions import InvalidFileException
from pydantic import EmailStr, TypeAdapter, ValidationError

EXCEL_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MAX_IMPORT_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_IMPORT_ROWS = 200

_EMAIL_ADAPTER = TypeAdapter(EmailStr)

_NAME_HEADERS = {"nombre", "name", "participante", "nombre completo", "full name"}
_EMAIL_HEADERS = {"email", "correo", "correo electronico", "e-mail", "mail"}
_EXCLUSION_HEADERS = {
    "exclusiones",
    "exclusions",
    "excluidos",
    "excluded",
    "exclusiones (emails)",
    "exclusiones emails",
    "exclusiones (nombres)",
}


class ExcelImportError(Exception):
    """Raised when an uploaded Excel file fails validation or parsing."""


@dataclass
class ImportedParticipantOperation:
    mode: str  # "create" or "update"
    participant_id: str
    name: str
    email: str
    excluded_participant_ids: List[str]
    old_email: Optional[str] = None


def _normalize_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value)
    without_accents = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", without_accents).strip().lower()


def _set_text_cell(ws: Any, row: int, col: int, value: str) -> Any:
    cell = ws.cell(row=row, column=col)
    cell.value = value
    cell.data_type = "s"
    return cell


def _style_header_row(ws: Any, headers: List[str]) -> None:
    header_fill = PatternFill(start_color="991B1B", end_color="991B1B", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)
    for col_idx, title in enumerate(headers, start=1):
        cell = _set_text_cell(ws, 1, col_idx, title)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 24
    ws.freeze_panes = "A2"


def _add_instructions_sheet(wb: Workbook) -> None:
    ws_help = wb.create_sheet(title="Instrucciones")
    _style_header_row(ws_help, ["Campo / Regla", "Descripción"])

    instructions = [
        ("Nombre", "Nombre completo del participante (obligatorio)."),
        ("Email", "Correo electrónico único del participante (obligatorio)."),
        (
            "Exclusiones",
            "Nombres (o correos electrónicos) de las personas a las que NO debe regalar, separados por coma (,). Ejemplo: Ana García, Luis Pérez",
        ),
        (
            "Sorteo del año anterior",
            "Si descargaste este archivo de un grupo ya sorteado, la columna Exclusiones ya incluye a la persona que le tocó a cada participante en ese sorteo.",
        ),
        (
            "Importación",
            "Crea un nuevo grupo para el próximo año, entra al grupo y usa 'Importar Excel' para cargar la hoja 'Participantes'.",
        ),
    ]
    for row_idx, (topic, desc) in enumerate(instructions, start=2):
        topic_cell = _set_text_cell(ws_help, row_idx, 1, topic)
        topic_cell.font = Font(bold=True)
        desc_cell = _set_text_cell(ws_help, row_idx, 2, desc)
        desc_cell.alignment = Alignment(wrap_text=True)

    ws_help.column_dimensions["A"].width = 26
    ws_help.column_dimensions["B"].width = 82


def _autofit_columns(ws: Any, widths: List[int]) -> None:
    letters = ["A", "B", "C", "D"]
    for idx, width in enumerate(widths):
        ws.column_dimensions[letters[idx]].width = max(18, min(65, width + 4))


def generate_template_workbook() -> bytes:
    """Generate an empty Excel template ready to fill and import."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Participantes"
    _style_header_row(ws, ["Nombre", "Email", "Exclusiones"])
    _autofit_columns(ws, [24, 30, 44])
    _add_instructions_sheet(wb)

    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def generate_participants_workbook(
    group_name: str,
    participants: List[Dict[str, Any]],
    assignments: Optional[List[Dict[str, Any]]] = None,
) -> bytes:
    """
    Generate an .xlsx workbook containing all participants with real emails and exclusions.

    When `assignments` are provided (e.g. from a completed draw), each participant's
    assigned receiver is merged into their exclusions so it carries forward to next year.
    """
    wb = Workbook()
    ws = wb.active
    ws.title = "Participantes"
    _style_header_row(ws, ["Nombre", "Email", "Exclusiones"])

    part_by_id = {p["participant_id"]: p for p in participants}
    name_counts: Dict[str, int] = {}
    for p in participants:
        norm_name = _normalize_text(str(p.get("name", "")))
        if norm_name:
            name_counts[norm_name] = name_counts.get(norm_name, 0) + 1

    assignment_by_giver: Dict[str, str] = {}
    if assignments:
        for assignment in assignments:
            giver_id = assignment.get("giver_id")
            receiver_id = assignment.get("receiver_id")
            if giver_id and receiver_id:
                assignment_by_giver[giver_id] = receiver_id

    sorted_participants = sorted(participants, key=lambda p: (p.get("name", "").lower(), p.get("email", "").lower()))
    col_widths = [len("Nombre"), len("Email"), len("Exclusiones")]

    for row_idx, participant in enumerate(sorted_participants, start=2):
        pid = participant["participant_id"]
        name = str(participant.get("name", "")).strip()
        email = str(participant.get("email", "")).strip()

        excluded_ids: Set[str] = set(participant.get("excluded_participant_ids", []))
        if pid in assignment_by_giver:
            excluded_ids.add(assignment_by_giver[pid])
        excluded_ids.discard(pid)

        excluded_labels: Set[str] = set()
        for ex_id in excluded_ids:
            if ex_id not in part_by_id:
                continue
            target = part_by_id[ex_id]
            target_name = str(target.get("name", "")).strip()
            target_email = str(target.get("email", "")).strip()
            norm_target_name = _normalize_text(target_name)
            # Show name for readability; fall back to email only when duplicate names would be ambiguous on re-import
            if target_name and name_counts.get(norm_target_name, 0) == 1:
                excluded_labels.add(target_name)
            elif target_email:
                excluded_labels.add(target_email)

        exclusions_str = ", ".join(sorted(excluded_labels, key=str.lower))

        _set_text_cell(ws, row_idx, 1, name)
        _set_text_cell(ws, row_idx, 2, email)
        _set_text_cell(ws, row_idx, 3, exclusions_str)

        col_widths[0] = max(col_widths[0], len(name))
        col_widths[1] = max(col_widths[1], len(email))
        col_widths[2] = max(col_widths[2], len(exclusions_str))

    _autofit_columns(ws, col_widths)
    _add_instructions_sheet(wb)

    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _select_worksheet(wb: Workbook) -> Any:
    for sheet in wb.worksheets:
        if _normalize_text(sheet.title) in {"participantes", "participants"}:
            return sheet
    return wb.active


def _cell_str(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _split_exclusions(raw: str) -> List[str]:
    if not raw:
        return []
    return [token.strip() for token in re.split(r"[,;]+", raw) if token.strip()]


def parse_participants_workbook(
    file_bytes: bytes,
    existing_participants: List[Dict[str, Any]],
) -> List[ImportedParticipantOperation]:
    """
    Parse and validate an uploaded .xlsx workbook of participants and exclusions.

    Performs two-pass resolution so participants can exclude others defined later
    in the same spreadsheet or already registered in the target group.
    """
    if not file_bytes:
        raise ExcelImportError("El archivo Excel está vacío.")
    if len(file_bytes) > MAX_IMPORT_BYTES:
        raise ExcelImportError("El archivo Excel supera el tamaño máximo permitido (2 MB).")

    try:
        wb = load_workbook(BytesIO(file_bytes), data_only=True, read_only=True)
    except (InvalidFileException, BadZipFile, KeyError, OSError, ValueError) as exc:
        raise ExcelImportError(
            "No se pudo leer el archivo. Asegúrate de subir un archivo Excel válido (.xlsx)."
        ) from exc

    try:
        ws = _select_worksheet(wb)
        rows_iter = ws.iter_rows(values_only=True)

        header_row: Optional[Tuple[Any, ...]] = None
        header_row_num = 0
        for idx, row in enumerate(rows_iter, start=1):
            if any(_cell_str(cell) for cell in row):
                header_row = row
                header_row_num = idx
                break

        if not header_row:
            raise ExcelImportError("El archivo Excel está vacío y no contiene encabezados.")

        name_col: Optional[int] = None
        email_col: Optional[int] = None
        exclusions_col: Optional[int] = None

        for col_idx, raw_header in enumerate(header_row):
            normalized = _normalize_text(_cell_str(raw_header))
            if not normalized:
                continue
            if name_col is None and normalized in _NAME_HEADERS:
                name_col = col_idx
            elif email_col is None and normalized in _EMAIL_HEADERS:
                email_col = col_idx
            elif exclusions_col is None and normalized in _EXCLUSION_HEADERS:
                exclusions_col = col_idx

        if name_col is None or email_col is None:
            raise ExcelImportError(
                "El archivo Excel debe tener las columnas 'Nombre' y 'Email' en la primera fila."
            )

        parsed_rows: List[Dict[str, Any]] = []
        seen_emails: Set[str] = set()

        for row_num, row in enumerate(rows_iter, start=header_row_num + 1):
            if not any(_cell_str(cell) for cell in row):
                continue

            if len(parsed_rows) >= MAX_IMPORT_ROWS:
                raise ExcelImportError(
                    f"El archivo supera el límite de {MAX_IMPORT_ROWS} participantes por carga."
                )

            name = _cell_str(row[name_col]) if name_col < len(row) else ""
            raw_email = _cell_str(row[email_col]) if email_col < len(row) else ""
            exclusions_raw = (
                _cell_str(row[exclusions_col])
                if exclusions_col is not None and exclusions_col < len(row)
                else ""
            )

            if not name:
                raise ExcelImportError(f"Fila {row_num}: el campo 'Nombre' es obligatorio.")
            if not raw_email:
                raise ExcelImportError(f"Fila {row_num} ({name}): el campo 'Email' es obligatorio.")

            try:
                validated_email = str(_EMAIL_ADAPTER.validate_python(raw_email))
            except ValidationError as exc:
                raise ExcelImportError(
                    f"Fila {row_num} ({name}): el correo '{raw_email}' no tiene un formato válido."
                ) from exc

            email_lower = validated_email.lower()
            if email_lower in seen_emails:
                raise ExcelImportError(
                    f"Fila {row_num}: el correo '{validated_email}' está duplicado dentro del archivo Excel."
                )
            seen_emails.add(email_lower)

            parsed_rows.append(
                {
                    "row_num": row_num,
                    "name": name,
                    "email": validated_email,
                    "email_lower": email_lower,
                    "exclusion_tokens": _split_exclusions(exclusions_raw),
                }
            )
    finally:
        wb.close()

    if not parsed_rows:
        raise ExcelImportError("El archivo Excel no contiene participantes para importar.")

    existing_by_email: Dict[str, Dict[str, Any]] = {
        str(p["email"]).strip().lower(): p for p in existing_participants
    }
    existing_by_id: Dict[str, Dict[str, Any]] = {
        p["participant_id"]: p for p in existing_participants
    }

    # Pass 1: Assign/resolve participant_ids and build unified lookup maps
    email_to_id: Dict[str, str] = {
        email_lower: p["participant_id"] for email_lower, p in existing_by_email.items()
    }
    effective_names: Dict[str, str] = {
        p["participant_id"]: str(p["name"]).strip() for p in existing_participants
    }

    for row_data in parsed_rows:
        existing = existing_by_email.get(row_data["email_lower"])
        if existing:
            pid = existing["participant_id"]
            row_data["mode"] = "update"
            row_data["old_email"] = existing["email"]
        else:
            pid = f"p-{uuid.uuid4().hex[:8]}"
            row_data["mode"] = "create"
            row_data["old_email"] = None
            email_to_id[row_data["email_lower"]] = pid

        row_data["participant_id"] = pid
        effective_names[pid] = row_data["name"]

    name_to_ids: Dict[str, List[str]] = {}
    for pid, eff_name in effective_names.items():
        norm_name = _normalize_text(eff_name)
        if norm_name:
            name_to_ids.setdefault(norm_name, []).append(pid)

    # Pass 2: Resolve exclusion tokens into participant_ids
    operations: List[ImportedParticipantOperation] = []
    for row_data in parsed_rows:
        pid = row_data["participant_id"]
        resolved_exclusions: List[str] = []
        seen_exclusions: Set[str] = set()

        for token in row_data["exclusion_tokens"]:
            token_lower = token.strip().lower()
            target_id: Optional[str] = None

            if token_lower in email_to_id:
                target_id = email_to_id[token_lower]
            elif token in existing_by_id:
                target_id = token
            else:
                norm_token = _normalize_text(token)
                matching_ids = name_to_ids.get(norm_token, [])
                if len(matching_ids) > 1:
                    raise ExcelImportError(
                        f"Fila {row_data['row_num']} ({row_data['name']}): el nombre excluido '{token}' coincide con varios participantes. Usa el correo electrónico."
                    )
                if len(matching_ids) == 1:
                    target_id = matching_ids[0]

            if target_id is None:
                raise ExcelImportError(
                    f"Fila {row_data['row_num']} ({row_data['name']}): no se encontró al participante excluido '{token}' en el archivo ni en el grupo."
                )

            if target_id != pid and target_id not in seen_exclusions:
                seen_exclusions.add(target_id)
                resolved_exclusions.append(target_id)

        operations.append(
            ImportedParticipantOperation(
                mode=row_data["mode"],
                participant_id=pid,
                name=row_data["name"],
                email=row_data["email"],
                excluded_participant_ids=resolved_exclusions,
                old_email=row_data["old_email"],
            )
        )

    return operations
