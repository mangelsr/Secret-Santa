from unittest.mock import MagicMock, patch

import pytest
from botocore.exceptions import ClientError

from app.services.dynamodb import (
    DrawAlreadyInProgressError,
    DuplicateEmailError,
    DynamoDBService,
    GroupClosedError,
    ParticipantNotFoundError,
    _serialize_dict,
)


def _client_error(code: str, reasons=None) -> ClientError:
    payload = {"Error": {"Code": code, "Message": "error"}}
    if reasons is not None:
        payload["CancellationReasons"] = reasons
    return ClientError(payload, "TestOp")


def _make_service():
    with patch("app.services.dynamodb.boto3.resource") as mock_resource:
        mock_table = MagicMock()
        mock_table.name = "santa-secreto-groups-test"
        mock_client = MagicMock()
        mock_table.meta.client = mock_client
        mock_resource.return_value.Table.return_value = mock_table
        service = DynamoDBService()
    return service, mock_table, mock_client


def test_serialize_dict():
    serialized = _serialize_dict({"PK": "GROUP#g1", "count": 2})
    assert serialized == {"PK": {"S": "GROUP#g1"}, "count": {"N": "2"}}


def test_create_and_get_group():
    service, mock_table, _ = _make_service()
    created = service.create_group("g1", "Familia", "a@b.com", "hash", "2026-12-01T00:00:00Z")
    assert created["group_id"] == "g1"
    assert created["status"] == "OPEN"
    mock_table.put_item.assert_called_once()

    mock_table.get_item.return_value = {"Item": created}
    assert service.get_group("g1") == created


def test_passcode_attempts_and_reset():
    service, mock_table, _ = _make_service()
    mock_table.update_item.return_value = {"Attributes": {"failed_passcode_attempts": 2}}
    attempts = service.record_failed_passcode_attempt("g1", max_attempts=5, lockout_seconds=900, now_ts=1000)
    assert attempts == 2
    assert mock_table.update_item.call_count == 1

    mock_table.update_item.reset_mock()
    mock_table.update_item.return_value = {"Attributes": {"failed_passcode_attempts": 5}}
    attempts_locked = service.record_failed_passcode_attempt(
        "g1", max_attempts=5, lockout_seconds=900, now_ts=1000
    )
    assert attempts_locked == 5
    assert mock_table.update_item.call_count == 2

    mock_table.update_item.reset_mock()
    service.reset_passcode_attempts("g1")
    mock_table.update_item.assert_called_once()


def test_add_participant_success_and_errors():
    service, _, mock_client = _make_service()
    item = service.add_participant(
        group_id="g1",
        participant_id="p1",
        name="Ana",
        email="Ana@example.com",
        excluded_participant_ids=[],
        created_at="2026-12-01T00:00:00Z",
        edit_passcode_hash="pinhash",
    )
    assert item["edit_passcode_hash"] == "pinhash"
    mock_client.transact_write_items.assert_called_once()

    # Without edit_passcode_hash
    item2 = service.add_participant("g1", "p2", "Bob", "bob@example.com", ["p1"], "2026-12-01T00:00:00Z")
    assert "edit_passcode_hash" not in item2

    # Group closed / missing
    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException",
        reasons=[{"Code": "ConditionalCheckFailed"}, {"Code": "None"}],
    )
    with pytest.raises(GroupClosedError):
        service.add_participant("g1", "p3", "C", "c@example.com", [], "now")

    # Duplicate email
    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException",
        reasons=[{"Code": "None"}, {"Code": "ConditionalCheckFailed"}],
    )
    with pytest.raises(DuplicateEmailError):
        service.add_participant("g1", "p3", "C", "c@example.com", [], "now")

    # Unexpected ClientError re-raises
    mock_client.transact_write_items.side_effect = _client_error("InternalServerError")
    with pytest.raises(ClientError):
        service.add_participant("g1", "p3", "C", "c@example.com", [], "now")


def test_queries_and_get_participant():
    service, mock_table, _ = _make_service()
    mock_table.query.side_effect = [
        {"Items": [{"participant_id": "p1"}], "LastEvaluatedKey": {"PK": "GROUP#g1", "SK": "PARTICIPANT#p1"}},
        {"Items": [{"participant_id": "p2"}]},
    ]
    participants = service.get_participants("g1")
    assert [p["participant_id"] for p in participants] == ["p1", "p2"]
    assert mock_table.query.call_count == 2

    mock_table.query.side_effect = [{"Items": [{"giver_id": "p1"}]}]
    assert service.get_assignments("g1") == [{"giver_id": "p1"}]

    mock_table.get_item.return_value = {"Item": {"participant_id": "p1"}}
    assert service.get_participant("g1", "p1") == {"participant_id": "p1"}


def test_update_participant_branches():
    service, _, mock_client = _make_service()

    # Same email -> 2 transact items (no email lock put/delete)
    res_same = service.update_participant("g1", "p1", "Ana", "ana@example.com", [], "ANA@example.com", "now")
    assert res_same["name"] == "Ana"
    assert len(mock_client.transact_write_items.call_args.kwargs["TransactItems"]) == 2

    # Changed email -> 4 transact items
    mock_client.transact_write_items.reset_mock()
    res_diff = service.update_participant("g1", "p1", "Ana", "new@example.com", ["p2"], "old@example.com", "now")
    assert res_diff["email"] == "new@example.com"
    assert len(mock_client.transact_write_items.call_args.kwargs["TransactItems"]) == 4

    # Error mappings
    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException", [{"Code": "ConditionalCheckFailed"}]
    )
    with pytest.raises(GroupClosedError):
        service.update_participant("g1", "p1", "Ana", "new@example.com", [], "old@example.com", "now")

    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException", [{"Code": "None"}, {"Code": "ConditionalCheckFailed"}]
    )
    with pytest.raises(ParticipantNotFoundError):
        service.update_participant("g1", "p1", "Ana", "new@example.com", [], "old@example.com", "now")

    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException",
        [{"Code": "None"}, {"Code": "None"}, {"Code": "ConditionalCheckFailed"}],
    )
    with pytest.raises(DuplicateEmailError):
        service.update_participant("g1", "p1", "Ana", "new@example.com", [], "old@example.com", "now")

    mock_client.transact_write_items.side_effect = _client_error("ValidationException")
    with pytest.raises(ClientError):
        service.update_participant("g1", "p1", "Ana", "new@example.com", [], "old@example.com", "now")


def test_delete_participant_branches():
    service, _, mock_client = _make_service()
    service.delete_participant("g1", "p1", "Ana@example.com", "now")
    mock_client.transact_write_items.assert_called_once()

    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException", [{"Code": "ConditionalCheckFailed"}]
    )
    with pytest.raises(GroupClosedError):
        service.delete_participant("g1", "p1", "ana@example.com", "now")

    mock_client.transact_write_items.side_effect = _client_error(
        "TransactionCanceledException", [{"Code": "None"}, {"Code": "ConditionalCheckFailed"}]
    )
    with pytest.raises(ParticipantNotFoundError):
        service.delete_participant("g1", "p1", "ana@example.com", "now")

    mock_client.transact_write_items.side_effect = _client_error("ProvisionedThroughputExceededException")
    with pytest.raises(ClientError):
        service.delete_participant("g1", "p1", "ana@example.com", "now")


def test_begin_draw_transactional_and_batch_fallback():
    service, mock_table, mock_client = _make_service()

    # <= 99 assignments uses transact_write_items
    small_assignments = {"p1": "p2", "p2": "p3", "p3": "p1"}
    service.begin_draw("g1", small_assignments, "now")
    mock_client.transact_write_items.assert_called_once()

    mock_client.transact_write_items.side_effect = _client_error("TransactionCanceledException", [])
    with pytest.raises(DrawAlreadyInProgressError):
        service.begin_draw("g1", small_assignments, "now")

    mock_client.transact_write_items.side_effect = _client_error("InternalServerError")
    with pytest.raises(ClientError):
        service.begin_draw("g1", small_assignments, "now")

    # > 99 assignments uses update_item + batch_writer
    large_assignments = {f"p{i}": f"p{(i + 1) % 100}" for i in range(100)}
    mock_batch = MagicMock()
    mock_table.batch_writer.return_value.__enter__.return_value = mock_batch
    service.begin_draw("g1", large_assignments, "now")
    mock_table.update_item.assert_called_once()
    assert mock_batch.put_item.call_count == 100

    mock_table.update_item.side_effect = _client_error("ConditionalCheckFailedException")
    with pytest.raises(DrawAlreadyInProgressError):
        service.begin_draw("g1", large_assignments, "now")

    mock_table.update_item.side_effect = _client_error("InternalServerError")
    with pytest.raises(ClientError):
        service.begin_draw("g1", large_assignments, "now")


def test_retry_status_and_finalize_helpers():
    service, mock_table, _ = _make_service()
    service.acquire_retry_draw("g1", "now")
    mock_table.update_item.assert_called_once()

    mock_table.update_item.side_effect = _client_error("ConditionalCheckFailedException")
    with pytest.raises(DrawAlreadyInProgressError):
        service.acquire_retry_draw("g1", "now")

    mock_table.update_item.side_effect = _client_error("ThrottlingException")
    with pytest.raises(ClientError):
        service.acquire_retry_draw("g1", "now")

    mock_table.update_item.side_effect = None
    mock_table.update_item.reset_mock()
    service.update_assignment_status("g1", "p1", "SENT", "now")
    service.finalize_draw_status("g1", "CLOSED", "now")
    service.close_group("g1", "now")
    assert mock_table.update_item.call_count == 3
