"""Provider-neutral research candidates from IndianAPI stockFinancialMap.

No authentication, commercial entitlement or financial verification is inferred.
All amounts remain in original provider units until independently established.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal, InvalidOperation
import re

FLAGS = dict(financial_evidence_verified=False, authorized_for_valuation=False,
             authorized_for_buffett=False, authorized_for_customer_display=False)
# These names deliberately preserve vendor scope rather than asserting statutory equivalence.
FIELDS = {
    'INC': {'TotalRevenue': 'vendor_total_revenue', 'Revenue': 'vendor_revenue',
            'NetIncome': 'vendor_net_income', 'NetIncomeAfterTaxes': 'vendor_profit_after_tax',
            'OperatingIncome': 'vendor_operating_income', 'GrossProfit': 'vendor_gross_profit',
            'CostofRevenueTotal': 'vendor_cost_of_revenue', 'NetIncomeBeforeTaxes': 'vendor_profit_before_tax',
            'InterestIncomeBank': 'vendor_bank_interest_income', 'TotalInterestExpense': 'vendor_interest_expense',
            'NetInterestIncome': 'vendor_net_interest_income', 'LoanLossProvision': 'vendor_loan_loss_provision',
            'TotalPremiumsEarned': 'vendor_premiums_earned', 'NetInvestmentIncome': 'vendor_investment_income',
            'DilutedNormalizedEPS': 'vendor_normalized_diluted_eps',
            'DilutedEPSExcludingExtraOrdItems': 'vendor_diluted_eps_excluding_extraordinary',
            'DPS-CommonStockPrimaryIssue': 'vendor_dividend_per_share',
            'DilutedWeightedAverageShares': 'vendor_diluted_weighted_average_shares',
            'MinorityInterest': 'vendor_profit_minority_interest'},
    'BAL': {'TotalAssets': 'vendor_total_assets', 'TotalLiabilities': 'vendor_total_liabilities',
            'TotalEquity': 'vendor_total_equity', 'MinorityInterest': 'vendor_balance_minority_interest',
            'TotalLiabilitiesShareholders\'Equity': 'vendor_balance_total', 'TotalDebt': 'vendor_total_debt',
            'TotalLongTermDebt': 'vendor_long_term_debt', 'CapitalLeaseObligations': 'vendor_capital_lease_obligations',
            'CurrentPortofLTDebt/CapitalLeases': 'vendor_current_debt_and_leases',
            'CashEquivalents': 'vendor_cash_equivalents', 'Cash': 'vendor_cash',
            'CashandShortTermInvestments': 'vendor_cash_and_short_term_investments',
            'CashDuefromBanks': 'vendor_cash_due_from_banks', 'TotalCurrentAssets': 'vendor_current_assets',
            'TotalCurrentLiabilities': 'vendor_current_liabilities', 'TotalCommonSharesOutstanding': 'vendor_common_shares',
            'NetLoans': 'vendor_net_loans', 'TotalDeposits': 'vendor_deposits',
            'PolicyLiabilities': 'vendor_policy_liabilities', 'NoteReceivable-LongTerm': 'vendor_long_term_notes_receivable'},
    'CAS': {'CashfromOperatingActivities': 'vendor_operating_cash_flow',
            'CashfromInvestingActivities': 'vendor_investing_cash_flow',
            'CashfromFinancingActivities': 'vendor_financing_cash_flow',
            'NetChangeinCash': 'vendor_net_cash_change', 'ForeignExchangeEffects': 'vendor_fx_effects',
            'CapitalExpenditures': 'vendor_capex_signed', 'TotalCashDividendsPaid': 'vendor_dividends_signed',
            'Issuance(Retirement)ofStockNet': 'vendor_net_stock_issuance',
            'Issuance(Retirement)ofDebtNet': 'vendor_net_debt_issuance'},
}

def number(value):
    if not isinstance(value, str) or len(value) > 100 or not re.fullmatch(r'[+-]?\d+(?:\.\d+)?', value.strip()):
        return None
    try:
        result = Decimal(value.strip())
    except InvalidOperation:
        return None
    return str(result) if result.is_finite() else None


def normalize_period(period, *, source_hash, index):
    end = date.fromisoformat(period['EndDate'])
    fiscal = int(period['FiscalYear'])
    kind = period['Type']
    if kind not in ('Annual', 'Interim') or not 1900 <= fiscal <= 2200:
        raise ValueError('unsupported period')
    maps = period['stockFinancialMap']
    if not isinstance(maps, dict):
        raise ValueError('missing statement map')
    raw_fields, mapped, issues, lengths = {}, {}, [], {}
    for statement in ('INC', 'BAL', 'CAS'):
        rows = maps.get(statement)
        if not isinstance(rows, list) or not rows:
            issues.append('missing_statement:' + statement)
            continue
        fields = raw_fields[statement] = {}
        for row in rows:
            key = row.get('key')
            if not isinstance(key, str) or not key:
                raise ValueError('invalid financial key')
            if key in fields:
                raise ValueError('duplicate financial key:' + statement + ':' + key)
            value = row.get('value')
            if value is not None and not isinstance(value, str):
                raise ValueError('unexpected value type')
            item = {'raw_value': value, 'decimal': number(value), 'label': row.get('displayName'),
                    'source_hash': source_hash, 'period_index': index, 'statement': statement, 'key': key,
                    **FLAGS}
            fields[key] = item
            if key in FIELDS[statement]:
                mapped[FIELDS[statement][key]] = item
        lengths[statement] = fields.get('periodLength', {}).get('decimal')
    if kind == 'Annual' and any(lengths.get(s) is None or Decimal(lengths[s]) != 12 for s in ('INC','CAS')):
        issues.append('annual_duration_not_confirmed')
    if kind == 'Interim' and lengths.get('INC') != lengths.get('CAS'):
        issues.append('interim_flow_durations_differ')
    filing = period.get('StatementDate')
    try:
        if date.fromisoformat(filing) < end:
            issues.append('provider_statement_date_precedes_period_end')
    except (TypeError, ValueError):
        issues.append('provider_statement_date_invalid')
    def val(name):
        n = mapped.get(name, {}).get('decimal')
        return Decimal(n) if n is not None else None
    checks = {}
    def check(name, lhs, rhs):
        if lhs is None or rhs is None:
            checks[name] = {'status': 'unavailable'}
        else:
            diff = lhs-rhs
            checks[name] = {'status': 'pass' if abs(diff) <= Decimal('0.02') else 'review_required', 'difference_provider_units': str(diff)}
    a,l,e = (val('vendor_'+k) for k in ('total_assets','total_liabilities','total_equity'))
    check('vendor_balance_equation', a, l+e if l is not None and e is not None else None)
    check('vendor_balance_total', a, val('vendor_balance_total'))
    ni,pat,minor = (val('vendor_'+k) for k in ('net_income','profit_after_tax','profit_minority_interest'))
    check('vendor_profit_attribution', ni, pat+minor if pat is not None and minor is not None else None)
    interest, expense, nii = (val('vendor_'+k) for k in ('bank_interest_income','interest_expense','net_interest_income'))
    check('vendor_net_interest_income', nii, interest-expense if interest is not None and expense is not None else None)
    oc,ic,fc,fx,nc = (val('vendor_'+k) for k in ('operating_cash_flow','investing_cash_flow','financing_cash_flow','fx_effects','net_cash_change'))
    check('vendor_cash_flow_bridge', nc, oc+ic+fc+fx if all(x is not None for x in (oc,ic,fc,fx)) else None)
    return {'period_end':end.isoformat(),'fiscal_year':fiscal,'provider_period_type':kind,
            'provider_statement_date':filing,'filing_date':None,'duration_months_by_statement':lengths,
            'raw_fields':raw_fields,'mapped_candidates':mapped,'accounting_checks':checks,'issues':issues,
            'currency':None,'money_unit_scale':None,'share_unit_scale':None,'statement_basis':None,**FLAGS}


def normalize_payload(payload, *, requested_symbol, source_hash):
    if not re.fullmatch(r'[0-9a-f]{64}', source_hash):
        raise ValueError('invalid source hash')
    if not isinstance(payload, dict) or 'error' in payload or payload.get('success') is False:
        raise ValueError('provider error')
    periods = payload.get('financials')
    alternate = payload.get('stockFinancialData')
    if periods is None:
        periods = alternate
    elif alternate is not None and alternate != periods:
        raise ValueError('conflicting financial arrays')
    if not isinstance(periods, list) or not 1 <= len(periods) <= 100:
        raise ValueError('missing or excessive financial periods')
    results, rejected, seen = [], [], set()
    for idx, period in enumerate(periods):
        try:
            record = normalize_period(period, source_hash=source_hash, index=idx)
            identity = (record['period_end'], record['provider_period_type'])
            if identity in seen:
                raise ValueError('duplicate period identity')
            seen.add(identity)
            results.append(record)
        except (ValueError, TypeError, KeyError, AttributeError, InvalidOperation) as exc:
            rejected.append({'index':idx,'reason':str(exc)[:150]})
    if any('duplicate period identity' == r['reason'] for r in rejected):
        # Do not retain an arbitrarily selected version of a duplicate period.
        raise ValueError('ambiguous duplicate period identity')
    return {'requested_symbol':requested_symbol,'company_name':payload.get('companyName'),
            'industry':payload.get('industry'),'source_hash':source_hash,'identity_status':'review_required',
            'status':'research_candidate_only','periods':results,'rejected_periods':rejected,**FLAGS}
