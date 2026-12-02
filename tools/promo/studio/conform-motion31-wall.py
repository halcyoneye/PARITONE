"""Replace just the whole photo-wall phrase; reuse the existing groove master."""
from importlib import import_module
import json

v = import_module('conform-motion30-wall')
base = v.DEST
q = v.OUT/'qa/motion31-wall-orbit'
delivery = v.OUT/'PARITONE-Motion-31-QHD60-Tech-Commercial-Dynamic-Groove.mp4'

def main():
    assert base.exists() and not delivery.exists()
    pre, wall, candidate = (q/f'{name}.mp4' for name in ('prefix','wall','candidate'))
    v.ff('-i',base,'-map','0:v','-frames:v',119,'-c:v','copy',pre)
    v.ff('-framerate',60,'-start_number',119,'-i',q/'f%04d.png','-frames:v',124,'-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709','-c:v','libx264','-crf',11,'-bf',0,'-pix_fmt','yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-video_track_timescale',60000,wall)
    order=q/'master.ffconcat'
    parts=[(pre,119),(wall,124),(v.Q/'return-high.mp4',7),(v.Q/'tail.mp4',3429)]
    order.write_text('ffconcat version 1.0\n'+''.join(f"file '{p.as_posix()}'\nduration {n/60:.9f}\n" for p,n in parts),encoding='ascii')
    v.ff('-f','concat','-safe',0,'-i',order,'-i',base,'-map','0:v','-map','1:a','-c','copy','-bsf:v','setts=pts=N*1000:dts=N*1000:duration=1000','-video_track_timescale',60000,'-movflags','+faststart',candidate)
    old,new=v.hashes(base),v.hashes(candidate)
    assert len(old)==len(new)==251 and old[:119]==new[:119] and old[243:]==new[243:]
    before,after=(v.packets(path,'v:0') for path in (base,candidate))
    assert len(after)==3679 and after[251:]==before[251:] and all((p['pts'],p['dts'],p['duration'])==(i*1000,i*1000,1000) for i,p in enumerate(after))
    assert v.packets(base,'a:0')==v.packets(candidate,'a:0')
    v.ff('-i',candidate,'-map','0:v','-map','0:a','-f','null','-')
    v.ff('-i',candidate,'-t',5.8,'-map','0:v','-map','0:a','-c','copy','-movflags','+faststart',q/'opening-preview.mp4')
    (q/'verification.json').write_text(json.dumps(dict(replacement_frames=[119,242],unmodified_picture_frames=3555,identical_audio=True,continuous_frames=3679,full_decode=True),indent=2))
    candidate.rename(delivery)

if __name__=='__main__':main()
