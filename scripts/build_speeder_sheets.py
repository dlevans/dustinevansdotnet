"""Build public/projects/landspeeder/sheets.json from the skeleton cut-file DXF.

Usage:  pip install ezdxf
        python scripts/build_speeder_sheets.py path/to/Speeder_Skeleton_Sheets.dxf

Reads the SHEET, CUT_OUTSIDE, CUT_INSIDE and LABEL layers. Coordinates are kept
in inches, relative to each sheet's top-left corner, with y pointing down.
"""
import sys, json, ezdxf
doc = ezdxf.readfile(sys.argv[1]); msp = doc.modelspace()
def pts(e): return [(float(p[0]), float(p[1])) for p in e.get_points('xy')]
def inside(pt, poly):
    x,y=pt; c=False
    for i in range(len(poly)):
        x1,y1=poly[i-1]; x2,y2=poly[i]
        if (y1>y)!=(y2>y) and x < x1+(y-y1)*(x2-x1)/(y2-y1): c=not c
    return c
sheets=[pts(e) for e in msp.query('LWPOLYLINE[layer=="SHEET"]')]
outs=[pts(e) for e in msp.query('LWPOLYLINE[layer=="CUT_OUTSIDE"]')]
ins=[pts(e) for e in msp.query('LWPOLYLINE[layer=="CUT_INSIDE"]')]
labels=[(e.dxf.text,(float(e.dxf.insert[0]),float(e.dxf.insert[1]))) for e in msp.query('TEXT') if not e.dxf.text.startswith('SHEET')]
out=[]; seen=set()
for si,s in enumerate(sorted(sheets,key=lambda s:min(p[1] for p in s))):
    x0=min(p[0] for p in s); y0=min(p[1] for p in s); w=max(p[0] for p in s)-x0; h=max(p[1] for p in s)-y0
    tr=lambda q:[round(q[0]-x0,3), round(h-(q[1]-y0),3)]
    sp=[]
    for o in outs:
        if not inside(o[0],s) and not (x0<=o[0][0]<=x0+w and y0<=o[0][1]<=y0+h): continue
        names=[n for n,pt in labels if inside(pt,o)]
        assert len(names)==1,(names)
        n=names[0]; seen.add(n)
        holes=[hh for hh in ins if inside(hh[0],o)]
        lab=[pt for nn,pt in labels if nn==n][0]
        sp.append({'n':n,'p':[sum((tr(q) for q in ring),[]) for ring in [o]+holes],'l':tr(lab)})
    out.append({'n':si+1,'w':round(w,3),'h':round(h,3),'parts':sp})
assert len(seen)==42, len(seen)
out_path = sys.argv[2] if len(sys.argv) > 2 else 'public/projects/landspeeder/sheets.json'
json.dump({'units':'in','sheets':out},open(out_path,'w'),separators=(',',':'))
print([len(s['parts']) for s in out])
