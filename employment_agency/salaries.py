"""Structured pay and provenance shared by imports, matching and research completion."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from math import isfinite
from urllib.parse import urlsplit

PERIODS = frozenset(('hour', 'day', 'week', 'month', 'year'))


def has_amount(salary):
    return isinstance(salary, dict) and any(
        isinstance(value, (float, int)) and not isinstance(value, bool) and isfinite(value) and value > 0
        for value in (salary.get('min'), salary.get('max'))
    )


def validate_floor(value):
    if value is None:
        return
    if (not isinstance(value, dict) or set(value) != {'minimum', 'currency', 'period'}
            or type(value.get('minimum')) not in (int, float)
            or not isfinite(value['minimum']) or value['minimum'] <= 0
            or not currency_code(value.get('currency')) or value.get('period') not in PERIODS):
        raise ValueError('Give a positive workspace salary floor, three-letter currency and pay period.')


def currency_code(value):
    return isinstance(value, str) and len(value) == 3 and value.isascii() and value.isalpha() and value.isupper()


def evidence_url(value):
    if not isinstance(value, str) or len(value) > 2048 or any(c.isspace() for c in value):
        return False
    try:
        url = urlsplit(value)
        return url.scheme in ('https', 'http') and bool(url.hostname) and url.username is None and url.password is None
    except ValueError:
        return False


def valid_date(value):
    try:
        reviewed = date.fromisoformat(value)
    except (TypeError, ValueError):
        return False
    return reviewed.isoformat() == value and reviewed <= datetime.now(timezone(timedelta(hours=14))).date()


def conversion_problem(value):
    if (not isinstance(value, dict) or not currency_code(value.get('currency'))
            or type(value.get('rate')) not in (int, float) or not isfinite(value['rate']) or value['rate'] <= 0
            or not valid_date(value.get('as_of')) or not evidence_url(value.get('source'))):
        return 'Give the comparison currency, positive exchange rate, date and exchange-rate source URL.'
    return ''


def estimate_problem(salary):
    evidence = salary.get('estimate')
    if not isinstance(evidence, dict):
        return 'Supply the evidence for the salary estimate.'
    low, high = salary.get('min'), salary.get('max')
    if not all(isinstance(n, (int, float)) and not isinstance(n, bool) and isfinite(n) and n > 0
               for n in (low, high)) or high < low:
        return 'Give the estimated lower and upper amounts. Use the same amount for a point estimate.'
    currency = salary.get('currency')
    if not currency_code(currency):
        return 'Give the three-letter currency of the salary estimate.'
    if salary.get('period') not in PERIODS:
        return 'Give the pay period for the salary estimate.'
    urls = evidence.get('sources')
    if not isinstance(urls, list) or not 1 <= len(urls) <= 20 or not all(map(evidence_url, urls)):
        return 'Cite the source URLs used to estimate this salary.'
    if not valid_date(evidence.get('as_of')):
        return 'Give the salary research date as YYYY-MM-DD, through today.'
    reason = evidence.get('reason')
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 4000:
        return 'Explain how the sources support the pay estimate for this role and location.'
    if evidence.get('confidence') not in ('low', 'medium', 'high'):
        return 'Give low, medium or high confidence for the salary estimate.'
    return ''


def published_range(low, high, currency, period, *, basis=''):
    """Read structured employer pay without inferring an unstated currency or unit."""
    parsed = []
    for value in (low, high):
        if value in (None, ''):
            parsed.append(0)
            continue
        try:
            amount = float(value)
        except (TypeError, ValueError, OverflowError):
            return {}
        if isinstance(value, bool) or not isfinite(amount) or amount < 0:
            return {}
        parsed.append(amount)
    low, high = parsed
    if not (low or high) or (high and low > high):
        return {}
    unit = str(period or '').lower().removeprefix('per-')
    unit = {'hourly': 'hour', 'daily': 'day', 'weekly': 'week', 'monthly': 'month',
            'yearly': 'year', 'annual': 'year'}.get(unit, unit)
    return {'salary': {'min': low, 'max': high, 'currency': str(currency or '').upper(),
                       'period': unit if unit in PERIODS else '', 'basis': basis}}


def schema_base_salary(value):
    if not isinstance(value, dict):
        return {}
    quantity = value.get('value')
    if not isinstance(quantity, dict):
        quantity = {'value': quantity}
    point = quantity.get('value')
    return published_range(quantity.get('minValue', point), quantity.get('maxValue', point),
                           value.get('currency'), quantity.get('unitText') or value.get('unitText'))


def research_problem(salary):
    if isinstance(salary, dict) and 'estimate' in salary:
        return estimate_problem(salary)
    if not has_amount(salary):
        return 'Check the employer listing for pay. If undisclosed, save a sourced estimate in Salary.'
    return ''


def minimum_conflict(salary, profile):
    minimum = profile.get('minimum', 0)
    if not minimum:
        return ''
    if not has_amount(salary) or salary.get('basis') != 'gross_base' or salary.get('period') not in PERIODS:
        return 'Salary cannot be compared to private minimum'
    rate = 1
    if salary.get('currency') != profile.get('currency'):
        conversion = salary.get('conversion')
        if conversion_problem(conversion) or conversion['currency'] != profile.get('currency'):
            return 'Salary cannot be compared to private minimum'
        rate = conversion['rate']
    # Calendar periods can be compared without assuming working days or hours.
    annual = {'year': 1, 'month': 12, 'week': 52}
    unit, target = salary['period'], profile.get('period')
    if unit != target and (unit not in annual or target not in annual):
        return 'Salary cannot be compared to private minimum'
    factor = Decimal(str(rate)) * annual.get(unit, 1)
    threshold = Decimal(str(minimum)) * annual.get(target, 1)
    maximum = salary.get('max') or 0
    label = 'Estimated' if 'estimate' in salary else 'Advertised'
    if maximum and Decimal(str(maximum)) * factor < threshold:
        return label + ' maximum below private minimum'
    lower = salary.get('min') or 0
    if not lower:
        return 'Salary lower bound is unknown for the private minimum'
    if Decimal(str(lower)) * factor < threshold:
        return label + ' lower bound below private minimum'
    return ''
