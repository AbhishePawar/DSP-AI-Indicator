"""Synthetic offline tests. Never register the test reviewer in an app."""
import ast
from types import SimpleNamespace as NS
from datetime import date
from dsp_platform.research_retrieval import indianapi_governed as g
from dsp_platform.research_retrieval.models import ResearchEvidenceRecord, ProvenanceRecord, SourceTier, EvidenceFreshness, EvidenceStatus
import os
import unittest
from pathlib import Path
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from dataclasses import replace
from unittest.mock import patch

from contracts.domain.instrument import Instrument
from contracts.enums import AssetClass
from data_engine import indianapi_reviewed as b
from data_engine.exceptions import ConnectorConfigurationError, InvalidProviderDataError
from data_engine.financial_statement.adapters import build_default_statement_adapter_from_env as statements
from data_engine.market_quote.adapters import build_default_quote_adapter_from_env as quotes
from data_engine.financial_statement.service import StatementQuery, FinancialStatementService
from data_engine.market_quote.service import MarketQuoteService
from data_engine.investment_data_provider import resolve_investment_data_provider
from dsp_platform.research_retrieval.indianapi_primary import IndianApiSnapshot

S = "TEST"
I = "INE467B01029"
instrument = Instrument(symbol=S, exchange="NSE", currency="INR", asset_class=AssetClass.EQUITY)
def rows(**fields):
    return [{"key": k, "value": str(v)} for k,v in fields.items()]

class Simulated:
    def __init__(self):
        now = datetime.now(UTC)
        self.calls = 0
        self.active = True
        self.data = {"currentPrice":{"NSE":"123.50"}, "financials":[
            {"EndDate":"2025-03-31","FiscalYear":"2025","Type":"Annual","StatementDate":"2025-05-01",
             "stockFinancialMap":{
                "INC":rows(periodLength=12, Revenue=400,NetIncome=50),
                "BAL":rows(TotalAssets=500,TotalLiabilities=300,TotalEquity=200),
                "CAS":rows(periodLength=12,CashfromOperatingActivities=35,
                           CashfromInvestingActivities=-15,CapitalExpenditures=-12)}}]}
        self.year = dict(period_end="2025-03-31",fiscal_year=2025,filing_date="2025-05-01",
            currency="INR",basis="consolidated",restated=False,document_sha256="b"*64,
            money_scale=1000,revenue_key="vendor_revenue",
            actual=dict(revenue=400000,net_income=50000,total_assets=500000,total_liabilities=300000,
                        total_equity=200000,operating_cash_flow=35000,investing_cash_flow=-15000,
                        capital_expenditures=12000))
        from dsp_platform.research_retrieval.models import EvidenceStatus, SourceTier, EvidenceFreshness
        self.year["records"] = {name: NS(status=EvidenceStatus.VERIFIED,
            freshness=EvidenceFreshness.CURRENT, ticker=S, metric_name=name, units="INR",
            metric_value=value, conflicts_with=[], rejection_reason=None, raw_excerpt="test fixture",
            provenance=NS(content_hash="b"*64,source_tier=SourceTier.PRIMARY,
                canonical_url="https://example.invalid/test",published_at=now,effective_period="2025-03-31"))
            for name,value in self.year["actual"].items()}
        self.review = b.Review(I,S,"a"*64,now+timedelta(seconds=60),(self.year,),
                               now,Decimal("123.50"),"c"*64,"consolidated","NSE","INR")
    def ready(self): return self.active
    def resolve_nse_isin(self,symbol): return I
    def verify(self,*args): return self.review
    def stock(self,symbol,*,isin):
        self.calls+=1
        return IndianApiSnapshot(symbol,"/stock","https://stock.indianapi.in/stock?name=TEST",
            datetime.now(UTC).isoformat(),"a"*64,self.data,True)

class Bridge(unittest.TestCase):
    def setUp(self):
        self.sim=Simulated()
        self.pair=b.Pair(self.sim,self.sim)
        self.q=StatementQuery(instrument)
        env=patch.dict(os.environ,{"DSP_INVESTMENT_DATA_PROVIDER":"indianapi","DSP_ENVIRONMENT":"production",
            "DSP_INDIANAPI_API_KEY":"offline-only","DSP_INDIANAPI_ENABLED":"true",
            "DSP_INDIANAPI_ACCESS_AUTHORIZED":"true"},clear=True)
        env.start()
        self.addCleanup(env.stop)
        state=patch.object(b,"_pair",None)
        state.start()
        self.addCleanup(state.stop)
    def reject(self):
        with self.assertRaises(InvalidProviderDataError):
            self.pair.statements.get_statements(self.q)
    def test_both_real_services_one_fetch(self):
        authority=Independent()
        b.install_reviewed_provider(g.GovernedReviewer(authority))
        self.sim=authority
        b._pair.client=self.sim
        fs=FinancialStatementService(statements()).get_statements(self.q)
        quote=MarketQuoteService(quotes()).get_quote(instrument)
        self.assertEqual(self.sim.calls,1)
        self.assertEqual(fs.periods[0].revenue.value,400000)
        self.assertEqual(fs.periods[0].capital_expenditures.value,12000)
        self.assertFalse(fs.periods[0].cash_and_equivalents.available)
        self.assertEqual(fs.identity.isin,I)
        self.assertEqual(quote.current_price.value,Decimal("123.50"))
        self.assertEqual(fs.provenance.metadata["snapshot"],quote.provenance.metadata["snapshot"])
    def test_missing_reviewer(self):
        for f in (statements,quotes):
            with self.assertRaises(ConnectorConfigurationError): f()
    def test_no_access(self):
        os.environ["DSP_INDIANAPI_ACCESS_AUTHORIZED"]="false"
        with self.assertRaises(ConnectorConfigurationError): b.install_reviewed_provider(g.GovernedReviewer(self.sim))
    def test_bad_host(self):
        os.environ["DSP_INDIANAPI_HOST"]="invalid.example"
        with self.assertRaises(ConnectorConfigurationError): b.install_reviewed_provider(g.GovernedReviewer(self.sim))
    def test_no_secret(self):
        del os.environ["DSP_INDIANAPI_API_KEY"]
        with self.assertRaises(ConnectorConfigurationError): b.install_reviewed_provider(g.GovernedReviewer(self.sim))
    def test_prior_providers(self):
        for name in ("auto","upstox","http"):
            self.assertEqual(resolve_investment_data_provider({"DSP_INVESTMENT_DATA_PROVIDER":name}),name)
        os.environ["DSP_INVESTMENT_DATA_PROVIDER"]="http"
        for f in (statements,quotes):
            with self.assertRaises(ConnectorConfigurationError): f()
        for tag in ("FINANCIAL_STATEMENT","MARKET_QUOTE"):
            os.environ[f"DSP_{tag}_API_KEY"]="dummy"
            os.environ[f"DSP_{tag}_BASE_URL"]="https://example.invalid"
        self.assertEqual(type(statements()).__name__,"ConfiguredHttpStatementAdapter")
        self.assertEqual(type(quotes()).__name__,"ConfiguredHttpQuoteAdapter")
    def test_no_access_after_service_cache(self):
        import logging
        self.addCleanup(logging.disable,logging.root.manager.disable)
        logging.disable(logging.CRITICAL)
        svc=FinancialStatementService(self.pair.statements)
        svc.get_statements(self.q)
        self.sim.active=False
        with self.assertRaises(InvalidProviderDataError): svc.get_statements(self.q)
    def test_wrong_instrument(self):
        for kw in [dict(exchange="BSE"),dict(currency="USD"),dict(isin="INE009A01021")]:
            with self.assertRaises(InvalidProviderDataError): self.pair.quotes.get_quote(replace(instrument,**kw))
        self.assertEqual(self.sim.calls,0)
    def test_rejected_primary(self):
        self.sim.year["records"]["revenue"].conflicts_with=["other"]
        self.reject()
    def test_wrong_filing(self):
        self.sim.year["records"]["revenue"].provenance.content_hash="d"*64
        self.reject()
    def test_snapshot_pair(self):
        root=Path(b.__file__).resolve().parents[1]
        tree=ast.parse((root/"dsp_platform/composition/authenticated_valuation.py").read_text())
        fn=next(n for n in tree.body if getattr(n,"name","")=="_check_reviewed_pair")
        scope=dict(AuthenticatedValuationError=ValueError,DATA_UNAVAILABLE="blocked")
        exec(compile(ast.Module(body=[fn],type_ignores=[]),"loader","exec"),scope)
        check=scope[fn.name]
        a=NS(provider_id="indianapi_reviewed",metadata={"snapshot":"a"*64})
        check(a,a)
        with self.assertRaises(ValueError): check(a,NS(provider_id=a.provider_id,metadata={"snapshot":"b"*64}))
        with self.assertRaises(ValueError): check(a,NS(provider_id="other",metadata=a.metadata))
    def test_unverified(self):
        self.sim.review=None
        self.reject()
    def test_bad_review(self):
        orig=self.sim.review
        for kw in [dict(isin="INE009A01021"),dict(currency="USD"),dict(response_sha256="e"*64),
                   dict(price=Decimal(100)),dict(basis="standalone"),dict(annual=()),
                   dict(expires_at=datetime.now(UTC)-timedelta(minutes=1))]:
            with self.subTest(kw=kw):
                self.sim.review=replace(orig,**kw)
                self.reject()
    def test_timestamp(self):
        for dt in (datetime.now(UTC)-timedelta(minutes=10),datetime.now(UTC)+timedelta(minutes=1),datetime.now()):
            self.sim.review=replace(self.sim.review,quote_time=dt)
            self.reject()
    def test_conflict(self):
        self.sim.year["actual"]["net_income"]=0
        self.reject()
    def test_unavailable(self):
        del self.sim.year["actual"]["total_assets"]
        self.reject()
    def test_duration(self):
        self.sim.data["financials"][0]["stockFinancialMap"]["CAS"][0]["value"]="6"
        self.reject()
    def test_duplicate(self):
        self.sim.data["financials"]*=2
        self.reject()
    def test_missing_price(self):
        del self.sim.data["currentPrice"]["NSE"]
        self.reject()
    def test_bad_unit(self):
        self.sim.year["money_scale"]=None
        self.reject()
    def test_unknown_provider(self):
        with self.assertRaises(ConnectorConfigurationError):
            resolve_investment_data_provider({"DSP_INVESTMENT_DATA_PROVIDER":"unknown"})
    def test_currency_expression_in_deployed_loader(self):
        root=Path(b.__file__).resolve().parents[1]
        tree=ast.parse((root/"dsp_platform/composition/authenticated_valuation.py").read_text())
        fn=next(n for n in tree.body if getattr(n,"name","")=="_canonical_valuation_exchange")
        scope={}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),"loader","exec"),scope)
        call=next(n for n in ast.walk(tree) if isinstance(n,ast.Call) and getattr(n.func,"id","")=="_fetch_statements")
        expr=next(k.value for k in call.keywords if k.arg=="currency")
        for ex,expected in [("NSE","INR"),("BSE_EQ","INR"),("NASDAQ","USD"),("LSE","GBP")]:
            self.assertEqual(eval(compile(ast.Expression(expr),"loader","eval"),scope,
                {"exchange":ex,"currency":"GBP" if ex=="LSE" else "USD"}),expected)

class Independent(Simulated):
    def __init__(self):
        super().__init__()
        self.data["financials"][0]["stockFinancialMap"]["BAL"]+=rows(TotalCommonSharesOutstanding=500)
        self.year["actual"]["shares_outstanding"]=500
        start,end=date(2024,4,1),date(2025,3,31)
        req=g.ResearchRequest(S,"NSE","INR",AssetClass.EQUITY,end,I)
        url="https://example.invalid/reviewed.pdf"
        prov=ProvenanceRecord("filing",SourceTier.PRIMARY,"fixture","2025-05-02",url,url,
            published_at="2025-05-01",effective_period=end.isoformat(),content_hash="b"*64)
        items=[]
        for key,value in self.year["actual"].items():
            name=g.NAMES.get(key,key)
            rec=ResearchEvidenceRecord("id-"+key,S,"test",EvidenceStatus.VERIFIED,prov,
                EvidenceFreshness.CURRENT,name,float(value),"shares" if key=="shares_outstanding" else "INR","fixture")
            items.append(g.ContextualEvidence(req,start,"consolidated",rec))
        f=g.Filing(start,end,2025,date(2025,5,1),"b"*64,1000,1,"vendor_revenue",tuple(items),False)
        now=datetime.now(UTC)
        self.release=g.Release(S,I,"NSE","INR","a"*64,"consolidated",(f,),Decimal("123.50"),
            now,"c"*64,now+timedelta(seconds=60),True,True,True,True)
    def lookup(self,*args):
        return self.release

class Governed(unittest.TestCase):
    def setUp(self):
        self.a=Independent()
        self.f=self.a.release.filings[0]
        self.pair=b.Pair(self.a,g.GovernedReviewer(self.a))
    def read(self):
        return self.pair.read(instrument)
    def block(self,**kw):
        self.a.release=replace(self.a.release,**kw)
        with self.assertRaises(InvalidProviderDataError): self.read()
    def change(self,**kw):
        self.block(filings=(replace(self.f,**kw),))
    def test_actual_evidence_types(self):
        _,rows,_,_=self.read()
        self.assertEqual(rows[0]["shares_outstanding"],500)
        self.assertEqual(rows[0]["net_income"],50000)
        self.assertEqual(rows[0]["total_equity"],200000)
    def test_revoke(self):
        self.read()
        self.block(valuation_permitted=False)
        self.assertEqual(self.a.calls,1)
    def test_unverified_identity(self): self.block(identity_verified=False)
    def test_unverified_quote(self): self.block(quote_verified=False)
    def test_scope(self): self.block(semantics_verified=False)
    def test_cross_basis(self): self.block(basis="standalone")
    def test_missing_investing(self):
        self.change(evidence=tuple(x for x in self.f.evidence if x.record.metric_name!="investing_cash_flow"))
    def test_conflicting_verified_records(self):
        x=self.f.evidence[0]
        self.change(evidence=self.f.evidence+(replace(x,record=replace(x.record,metric_value=9.0,evidence_id="conflict")),))
    def test_other_security(self):
        x=self.f.evidence[0]
        self.change(evidence=(replace(x,request=replace(x.request,isin="INE009A01021")),)+self.f.evidence[1:])
    def test_stale_evidence(self):
        x=self.f.evidence[0]
        self.change(evidence=(replace(x,record=replace(x.record,freshness=EvidenceFreshness.STALE)),)+self.f.evidence[1:])
    def test_short_year(self): self.change(start=date(2024,7,1))
    def test_missing_release(self):
        self.a.release=None
        with self.assertRaises(InvalidProviderDataError): self.read()
    def test_no_fixed_asset_proxy(self):
        items=tuple(replace(x,record=replace(x.record,metric_name="fixed_asset_purchase_cash_flow"))
                    if x.record.metric_name=="capital_expenditure" else x for x in self.f.evidence)
        self.change(evidence=items)
    def test_wrong_filing_date(self): self.change(filed=date(2025,5,2))
    def test_weighted_shares_excluded(self):
        self.a.data["financials"][0]["stockFinancialMap"]["BAL"][-1]["key"]="DilutedWeightedAverageShares"
        with self.assertRaises(InvalidProviderDataError): self.read()


class Fiscal(unittest.TestCase):
    def setUp(self):
        path=Path(g.__file__).with_name("research_case.py")
        fn=next(n for n in ast.parse(path.read_text()).body if getattr(n,"name","")=="_annual_window")
        scope={"date":date}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),"calendar_check","exec"),scope)
        self.ok=scope[fn.name]
    def test_default(self):
        self.assertTrue(self.ok(date(2025,4,1),date(2026,3,31),False))
        self.assertFalse(self.ok(date(2025,1,1),date(2025,12,31),False))
    def test_opt_in(self):
        self.assertTrue(self.ok(date(2025,1,1),date(2025,12,31),True))
        self.assertTrue(self.ok(date(2023,3,1),date(2024,2,29),True))
    def test_partial(self):
        self.assertFalse(self.ok(date(2025,2,1),date(2025,12,31),True))
        self.assertFalse(self.ok(date(2025,1,1),date(2025,12,30),True))
        self.assertFalse(self.ok(None,date(2025,12,31),True))

if __name__=="__main__": unittest.main(verbosity=2)
