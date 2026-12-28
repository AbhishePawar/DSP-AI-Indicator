"""Aggregate route diagnostics only. No vendor requests, credentials or document contents."""
import os,sys
from datetime import date
def offline(event,args):
    if event in ("socket.connect","socket.getaddrinfo","socket.sendto","subprocess.Popen","os.system"):
        raise RuntimeError("offline check only")
sys.addaudithook(offline)
try:
    from dsp_platform.research_retrieval.approved_pdf_provider import load_approved_routes, approved_pdf_provider
    from dsp_platform.research_retrieval.multi_document_research import ResearchIdentity
    routes=load_approved_routes(os.getenv("DSP_INTERNAL_REVIEWED_PDF_ROUTES","[]"))
    print("Validated routes",len(routes))
    print("TCS routes, all years",sum(r.identity.symbol=="TCS" for r in routes))
    for basis in ("consolidated","standalone"):
        ident=ResearchIdentity("TCS","NSE","INE467B01029","INR","equity",date(2026,3,31),basis,None)
        start=date(2025,4,1)
        provider=approved_pdf_provider(ident,start,routes,known_hashes=())
        print("TCS FY2026",basis,"MATCH" if provider is not None else "NO MATCH")
    print("Configuration only. PDF retrieval, cache and filing contents untested.")
except Exception as exc:
    print("Route check stopped",type(exc).__name__)
    raise SystemExit(1)
