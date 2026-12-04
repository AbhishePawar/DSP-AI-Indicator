from dsp_platform.research_retrieval.indianapi_normalizer import normalize_payload, number
import pytest

HASH = 'a'*64

def row(key, value):
    return {'key':key,'value':value,'displayName':key}

def payload():
    return {'companyName':'Example','financials':[{'EndDate':'2026-03-31','FiscalYear':'2026','Type':'Annual','StatementDate':'2021-03-31','stockFinancialMap':{'INC':[row('periodLength','12'),row('NetIncome','9'),row('NetIncomeAfterTaxes','10'),row('MinorityInterest','-1')],'BAL':[row('TotalAssets','100'),row('TotalEquity','30'),row('TotalLiabilities','70')],'CAS':[row('periodLength','12'),row('CapitalExpenditures','-5')]}}]}

def run(p):
    return normalize_payload(p,requested_symbol='EXAMPLE',source_hash=HASH)

def test_semantics_and_authority():
    out=run(payload()); p=out['periods'][0]
    assert p['mapped_candidates']['vendor_capex_signed']['decimal']=='-5'
    assert p['accounting_checks']['vendor_profit_attribution']['status']=='pass'
    assert p['accounting_checks']['vendor_balance_equation']['status']=='pass'
    assert p['currency'] is None and p['statement_basis'] is None
    assert p['filing_date'] is None and not out['authorized_for_valuation']
    assert 'provider_statement_date_precedes_period_end' in p['issues']

def test_interim_duration():
    p=payload(); q=p['financials'][0]; q['Type']='Interim'; q['stockFinancialMap']['INC'][0]['value']='3'; q['stockFinancialMap']['CAS'][0]['value']='6'
    assert 'interim_flow_durations_differ' in run(p)['periods'][0]['issues']

def test_conflicting_arrays():
    p=payload(); p['stockFinancialData']=[]
    with pytest.raises(ValueError,match='conflicting'): run(p)

def test_duplicate_period():
    p=payload(); p['financials']*=2
    with pytest.raises(ValueError,match='duplicate period'): run(p)

def test_duplicate_key():
    p=payload(); p['financials'][0]['stockFinancialMap']['BAL'].append(row('TotalAssets','999'))
    assert not run(p)['periods']

@pytest.mark.parametrize('value',[None,'NaN','Infinity','1e10','N/A','-','1,000'])
def test_unavailable_numeric(value):
    assert number(value) is None
