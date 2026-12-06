"""Compare an exported RFC 5322 message with the downloaded qualified archive."""
import argparse
import hashlib
import json
from email import policy
from email.parser import BytesParser
from pathlib import Path


def verify(message_path, archive_path, number, recipient, message_id):
    message = BytesParser(policy=policy.default).parsebytes(message_path.read_bytes())
    if message.get_all("Message-ID", []) != [message_id]:
        raise ValueError("MESSAGE_ID_MISMATCH")
    to = message.get_all("To", [])
    if len(to) != 1 or [a.addr_spec for a in to[0].addresses] != [recipient]:
        raise ValueError("RECIPIENT_MISMATCH")
    parts = [p for p in message.walk() if p.get_content_disposition() == "attachment" or p.get_filename()]
    if len(parts) != 1:
        raise ValueError("EXPECTED_ONE_ATTACHMENT")
    part = parts[0]
    if (part.get_content_type() != "application/pdf" or part.get_content_disposition() != "attachment"
            or part.get_filename() != number + ".pdf"):
        raise ValueError("PDF_METADATA_MISMATCH")
    received = part.get_payload(decode=True)
    archived = archive_path.read_bytes()
    if not archived.startswith(b"%PDF-") or received != archived:
        raise ValueError("PDF_BYTES_MISMATCH")
    if any(p.defects for p in message.walk()):
        raise ValueError("MALFORMED_MIME")
    return {"matched": True, "bytes": len(received), "sha256": hashlib.sha256(received).hexdigest()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--eml", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--number", required=True)
    parser.add_argument("--recipient", required=True)
    parser.add_argument("--message-id", required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.eml, args.archive, args.number, args.recipient, args.message_id)))
    except (ValueError, OSError) as exc:
        parser.exit(1, (str(exc) if isinstance(exc, ValueError) else "RECEIPT_FILE_ERROR") + "\n")
