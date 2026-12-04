"""Log scrubbing keeps health values and images out of log records."""

import logging

from log_scrub import HealthScrubFilter, scrub


def test_scrub_redacts_measures_and_images():
    text = scrub("systolic 185 mmHg and image_base64=" + ("A" * 100))
    assert "185" not in text
    assert "mmHg" not in text
    assert "AAAA" not in text
    assert "redacted" in text


def test_filter_rewrites_log_records(caplog):
    logger = logging.getLogger("coazon.scrubtest")
    logger.addFilter(HealthScrubFilter())
    logger.setLevel(logging.INFO)
    with caplog.at_level(logging.INFO, logger="coazon.scrubtest"):
        logger.info("reading 120/80 before save")
    assert "120/80" not in caplog.text
    assert "redacted" in caplog.text


def test_scrub_redacts_emails_and_exception_args():
    import logging

    from log_scrub import HealthScrubFilter, scrub

    assert "[redacted-email]" in scrub("user papa@coazon.app failed")
    rec = logging.LogRecord("coazon", logging.WARNING, __file__, 1, "failed: %s", (ValueError("presión: 180/110"),), None)
    HealthScrubFilter().filter(rec)
    assert "180/110" not in rec.getMessage()
