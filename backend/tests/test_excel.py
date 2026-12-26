from io import BytesIO
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
import pytest

from app.core.santa_draw import generate_secret_santa_draw
from app.main import app
from app.services.excel_service import (
    EXCEL_MEDIA_TYPE,
    MAX_IMPORT_BYTES,
    ExcelImportError,
    generate_participants_workbook,
    generate_template_workbook,
    parse_participants_workbook,
)
from tests.test_routes import InMemoryDynamoDBService

client = TestClient(app)


def _make_xlsx(rows, sheet_name="Participantes") -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    for row in rows:
        ws.append(row)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_generate_template_workbook_structure():
    data = generate_template_workbook()
    wb = load_workbook(BytesIO(data))
    assert wb.sheetnames == ["Participantes", "Instrucciones"]
    ws = wb["Participantes"]
    assert [ws.cell(1, 1).value, ws.cell(1, 2).value, ws.cell(1, 3).value] == [
        "Nombre",
        "Email",
        "Exclusiones",
    ]


def test_generate_participants_workbook_merges_draw_exclusions_and_prevents_formula_injection():
    participants = [
        {
            "participant_id": "p1",
            "name": "=Ana",
            "email": "ana@example.com",
            "excluded_participant_ids": ["p2", "p-deleted"],
        },
        {
            "participant_id": "p2",
            "name": "Bob",
            "email": "bob@example.com",
            "excluded_participant_ids": [],
        },
        {
            "participant_id": "p3",
            "name": "Carlos",
            "email": "carlos@example.com",
            "excluded_participant_ids": ["p1"],
        },
    ]
    assignments = [
        {"giver_id": "p1", "receiver_id": "p3"},
        {"giver_id": "p2", "receiver_id": "p1"},
        {"giver_id": "p3", "receiver_id": "p2"},
    ]

    xlsx_bytes = generate_participants_workbook("Navidad 2026", participants, assignments)
    wb = load_workbook(BytesIO(xlsx_bytes), data_only=False)
    ws = wb["Participantes"]

    # Sorted by name: =Ana, Bob, Carlos (exclusions exported by name)
    assert ws.cell(2, 1).value == "=Ana"
    assert ws.cell(2, 1).data_type == "s"
    assert ws.cell(2, 2).value == "ana@example.com"
    assert ws.cell(2, 3).value == "Bob, Carlos"

    assert ws.cell(3, 1).value == "Bob"
    assert ws.cell(3, 3).value == "=Ana"

    assert ws.cell(4, 1).value == "Carlos"
    assert ws.cell(4, 3).value == "=Ana, Bob"


def test_generate_participants_workbook_falls_back_to_email_for_duplicate_names():
    participants = [
        {
            "participant_id": "p1",
            "name": "Juan",
            "email": "juan1@example.com",
            "excluded_participant_ids": ["p2", "p3"],
        },
        {
            "participant_id": "p2",
            "name": "Juan",
            "email": "juan2@example.com",
            "excluded_participant_ids": [],
        },
        {
            "participant_id": "p3",
            "name": "Maria",
            "email": "maria@example.com",
            "excluded_participant_ids": [],
        },
    ]
    xlsx_bytes = generate_participants_workbook("Navidad", participants)
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb["Participantes"]
    # Duplicate "Juan" falls back to email while unique "Maria" stays as name
    assert ws.cell(2, 3).value == "juan2@example.com, Maria"


def test_parse_participants_workbook_supports_forward_refs_aliases_and_upsert():
    # Existing group has Bob (p-bob) and Diana (p-diana)
    existing = [
        {
            "participant_id": "p-bob",
            "name": "Bob Old",
            "email": "bob@example.com",
            "excluded_participant_ids": [],
        },
        {
            "participant_id": "p-diana",
            "name": "Diana",
            "email": "diana@example.com",
            "excluded_participant_ids": [],
        },
    ]
    xlsx_bytes = _make_xlsx(
        [
            ["Nombre Completo", "Correo Electrónico", "Excluidos"],
            ["Ana", "ana@example.com", "carlos@example.com; Bob; ana@example.com"],
            ["Bob", "BOB@example.com", "p-diana, carlos@example.com"],
            ["Carlos", "carlos@example.com", ""],
        ],
        sheet_name="Hoja1",
    )

    ops = parse_participants_workbook(xlsx_bytes, existing)
    assert len(ops) == 3

    ana, bob, carlos = ops
    assert ana.mode == "create"
    assert bob.mode == "update"
    assert bob.participant_id == "p-bob"
    assert bob.old_email == "bob@example.com"
    assert carlos.mode == "create"

    # Ana excluded Carlos (forward ref by email) and Bob (by name), ignoring self-exclusion
    assert ana.excluded_participant_ids == [carlos.participant_id, "p-bob"]
    # Bob excluded Diana (by participant_id) and Carlos (by email)
    assert bob.excluded_participant_ids == ["p-diana", carlos.participant_id]
    assert carlos.excluded_participant_ids == []


@pytest.mark.parametrize(
    "payload,existing,expected_msg",
    [
        (b"", [], "vacío"),
        (b"x" * (MAX_IMPORT_BYTES + 1), [], "tamaño máximo"),
        (b"not-an-excel", [], "No se pudo leer"),
        (_make_xlsx([]), [], "no contiene encabezados"),
        (_make_xlsx([["Nombre", "Edad"], ["Ana", "30"]]), [], "columnas 'Nombre' y 'Email'"),
        (_make_xlsx([["Nombre", "Email"]]), [], "no contiene participantes"),
        (_make_xlsx([["Nombre", "Email"], ["", "ana@example.com"]]), [], "'Nombre' es obligatorio"),
        (_make_xlsx([["Nombre", "Email"], ["Ana", ""]]), [], "'Email' es obligatorio"),
        (_make_xlsx([["Nombre", "Email"], ["Ana", "not-an-email"]]), [], "formato válido"),
        (
            _make_xlsx(
                [
                    ["Nombre", "Email"],
                    ["Ana", "ana@example.com"],
                    ["Ana 2", "ANA@example.com"],
                ]
            ),
            [],
            "duplicado",
        ),
        (
            _make_xlsx(
                [
                    ["Nombre", "Email", "Exclusiones"],
                    ["Ana", "ana@example.com", "nobody@example.com"],
                ]
            ),
            [],
            "no se encontró al participante excluido",
        ),
        (
            _make_xlsx(
                [
                    ["Nombre", "Email", "Exclusiones"],
                    ["Juan", "juan1@example.com", ""],
                    ["Juan", "juan2@example.com", ""],
                    ["Ana", "ana@example.com", "Juan"],
                ]
            ),
            [],
            "coincide con varios participantes",
        ),
        (
            _make_xlsx(
                [["Nombre", "Email"]]
                + [[f"User {i}", f"u{i}@example.com"] for i in range(201)]
            ),
            [],
            "límite de 200",
        ),
    ],
)
def test_parse_participants_workbook_validation_errors(payload, existing, expected_msg):
    with pytest.raises(ExcelImportError, match=expected_msg):
        parse_participants_workbook(payload, existing)


def test_excel_routes_end_to_end_next_year_workflow():
    fake_db = InMemoryDynamoDBService()

    with patch("app.api.routes.db_service", fake_db), \
         patch("app.api.routes.email_service.send_secret_santa_notification", return_value=True):
        # Template endpoint works without auth
        tpl_resp = client.get("/api/v1/excel/template")
        assert tpl_resp.status_code == 200
        assert tpl_resp.headers["content-type"].startswith(EXCEL_MEDIA_TYPE)
        assert "plantilla-santa-secreto.xlsx" in tpl_resp.headers["content-disposition"]

        # Create Year 1 group (2026)
        g1_resp = client.post(
            "/api/v1/groups",
            json={
                "name": "Familia Navideña 2026",
                "admin_email": "admin@example.com",
                "admin_passcode": "admin123",
            },
        )
        assert g1_resp.status_code == 201
        g1_id = g1_resp.json()["group_id"]

        # Register 4 participants in Year 1
        members = [
            ("Ana", "ana@example.com"),
            ("Bob", "bob@example.com"),
            ("Carlos", "carlos@example.com"),
            ("Diana", "diana@example.com"),
        ]
        p_ids = {}
        for name, email in members:
            r = client.post(
                f"/api/v1/groups/{g1_id}/participants",
                json={"name": name, "email": email, "excluded_participant_ids": []},
            )
            assert r.status_code == 201
            p_ids[email] = r.json()["participant_id"]

        # Set a Year-1 prior exclusion: Ana already excluded Bob
        client.put(
            f"/api/v1/groups/{g1_id}/participants/{p_ids['ana@example.com']}",
            headers={"X-Admin-Passcode": "admin123"},
            json={
                "name": "Ana",
                "excluded_participant_ids": [p_ids["bob@example.com"]],
            },
        )

        # Auth checks on export
        assert client.get(f"/api/v1/groups/missing/export").status_code == 404
        assert client.get(f"/api/v1/groups/{g1_id}/export").status_code == 401
        assert (
            client.get(
                f"/api/v1/groups/{g1_id}/export",
                headers={"X-Admin-Passcode": "wrong"},
            ).status_code
            == 401
        )

        # Export while OPEN only has prior exclusions (shown by name)
        open_export = client.get(
            f"/api/v1/groups/{g1_id}/export",
            headers={"X-Admin-Passcode": "admin123"},
        )
        assert open_export.status_code == 200
        wb_open = load_workbook(BytesIO(open_export.content))
        assert wb_open["Participantes"].cell(2, 3).value == "Bob"

        # DRAWING status blocks export with 409
        fake_db.groups[g1_id]["status"] = "DRAWING"
        assert (
            client.get(
                f"/api/v1/groups/{g1_id}/export",
                headers={"X-Admin-Passcode": "admin123"},
            ).status_code
            == 409
        )
        fake_db.groups[g1_id]["status"] = "OPEN"

        # Execute Year 1 draw
        draw_resp = client.post(
            f"/api/v1/groups/{g1_id}/draw",
            json={"admin_passcode": "admin123"},
        )
        assert draw_resp.status_code == 200
        assert draw_resp.json()["status"] == "CLOSED"

        year1_assignments = {
            a["giver_id"]: a["receiver_id"] for a in fake_db.get_assignments(g1_id)
        }
        year1_email_pairs = {
            fake_db.get_participant(g1_id, giver)["email"]: fake_db.get_participant(g1_id, recv)["email"]
            for giver, recv in year1_assignments.items()
        }

        # Export Year 1 Excel after draw -> must include Year 1 assignment in exclusions
        closed_export = client.get(
            f"/api/v1/groups/{g1_id}/export",
            headers={"X-Admin-Passcode": "admin123"},
        )
        assert closed_export.status_code == 200
        assert "Familia_Navidena_2026_participantes.xlsx" in closed_export.headers["content-disposition"]

        # Cannot import into CLOSED group
        closed_import = client.post(
            f"/api/v1/groups/{g1_id}/import",
            headers={"X-Admin-Passcode": "admin123"},
            files={"file": ("participants.xlsx", closed_export.content, EXCEL_MEDIA_TYPE)},
        )
        assert closed_import.status_code == 400

        # Create Year 2 group (2027)
        g2_resp = client.post(
            "/api/v1/groups",
            json={
                "name": "Familia 2027",
                "admin_email": "admin@example.com",
                "admin_passcode": "pass2027",
            },
        )
        assert g2_resp.status_code == 201
        g2_id = g2_resp.json()["group_id"]

        # Auth and error checks on import
        assert (
            client.post(
                f"/api/v1/groups/missing/import",
                headers={"X-Admin-Passcode": "pass2027"},
                files={"file": ("p.xlsx", closed_export.content, EXCEL_MEDIA_TYPE)},
            ).status_code
            == 404
        )
        assert (
            client.post(
                f"/api/v1/groups/{g2_id}/import",
                files={"file": ("p.xlsx", closed_export.content, EXCEL_MEDIA_TYPE)},
            ).status_code
            == 401
        )
        assert (
            client.post(
                f"/api/v1/groups/{g2_id}/import",
                headers={"X-Admin-Passcode": "pass2027"},
                files={"file": ("bad.xlsx", b"bad", EXCEL_MEDIA_TYPE)},
            ).status_code
            == 400
        )
        assert (
            client.post(
                f"/api/v1/groups/{g2_id}/import",
                headers={"X-Admin-Passcode": "pass2027"},
                files={"file": ("big.xlsx", b"x" * (MAX_IMPORT_BYTES + 1), EXCEL_MEDIA_TYPE)},
            ).status_code
            == 400
        )

        # Import Year 1 exported Excel into Year 2 group
        imp_resp = client.post(
            f"/api/v1/groups/{g2_id}/import",
            headers={"X-Admin-Passcode": "pass2027"},
            files={"file": ("Familia_2026.xlsx", closed_export.content, EXCEL_MEDIA_TYPE)},
        )
        assert imp_resp.status_code == 200
        imp_body = imp_resp.json()
        assert imp_body["created_count"] == 4
        assert imp_body["updated_count"] == 0
        assert imp_body["total_imported"] == 4

        # Verify Year 2 participants have Year 1 draw recipients + prior exclusions excluded
        g2_participants = fake_db.get_participants(g2_id)
        g2_by_id = {p["participant_id"]: p for p in g2_participants}
        g2_by_email = {p["email"]: p for p in g2_participants}

        for email, prev_receiver_email in year1_email_pairs.items():
            excluded_emails = {
                g2_by_id[eid]["email"] for eid in g2_by_email[email]["excluded_participant_ids"]
            }
            assert prev_receiver_email in excluded_emails
        # Ana still retains Bob from Year 1 prior exclusions as well
        ana_g2_exclusions = {
            g2_by_id[eid]["email"] for eid in g2_by_email["ana@example.com"]["excluded_participant_ids"]
        }
        assert "bob@example.com" in ana_g2_exclusions

        # Re-importing same Excel updates idempotently (0 created, 4 updated)
        reimp_resp = client.post(
            f"/api/v1/groups/{g2_id}/import",
            headers={"X-Admin-Passcode": "pass2027"},
            files={"file": ("Familia_2026.xlsx", closed_export.content, EXCEL_MEDIA_TYPE)},
        )
        assert reimp_resp.status_code == 200
        assert reimp_resp.json()["created_count"] == 0
        assert reimp_resp.json()["updated_count"] == 4

        # Year 2 draw respects all Year 1 exclusions + Year 1 draw assignments
        year2_draw = generate_secret_santa_draw(g2_participants)
        assert year2_draw is not None
        for giver_id, recv_id in year2_draw.items():
            giver_email = g2_by_id[giver_id]["email"]
            recv_email = g2_by_id[recv_id]["email"]
            assert recv_email != year1_email_pairs[giver_email]
