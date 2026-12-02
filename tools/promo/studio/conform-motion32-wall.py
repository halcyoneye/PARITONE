"""Deliver a bounded opening replacement against the V31 master."""
from importlib import import_module
import json

v = import_module('conform-motion30-wall')
previous = import_module('conform-motion31-wall')
base = previous.delivery
q = v.OUT / 'qa/motion32-base44-wall'
delivery = v.OUT / 'PARITONE-Motion-32-QHD60-Tech-Commercial-Dynamic-Groove.mp4'

def main():
    assert not delivery.exists()
    wall, candidate = (q / name for name in ('wall.mp4', 'candidate.mp4'))
    v.ff('-framerate',60,'-start_number',119,'-i',q/'f%04d.png','-frames:v',124,'-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709','-c:v','libx264','-crf',11,'-bf',0,'-pix_fmt','yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-video_track_timescale','60000',wall)
    order=q/'master.ffconcat'
    parts=[(previous.q/'prefix.mp4',119),(wall,124),(v.Q/'return-high.mp4',7),(v.Q/'tail.mp4',3429)]
    order.write_text('ffconcat version 1.0\n'+''.join(f"file '{p.as_posix()}'\nduration {n/60:.9f}\n" for p,n in parts),encoding='ascii')
    v.ff('-f','concat','-safe',0,'-i',order,'-i',base,'-map','0:v','-map','1:a','-c','copy','-bsf:v','setts=pts=N*1000:dts=N*1000:duration=1000','-video_track_timescale','60000','-movflags','+faststart',candidate)
    old,new=v.hashes(base),v.hashes(candidate)
    assert len(old)==len(new)==251 and old[:119]==new[:119] and old[243:]==new[243:]
    before,after=(v.packets(path,'v:0') for path in (base,candidate))
    assert len(before)==len(after)==3679 and after[251:]==before[251:]
    assert all((p['pts'],p['dts'],p['duration'])==(i*1000,i*1000,1000) for i,p in enumerate(after))
    audio=v.packets(base,'a:0');assert audio==v.packets(candidate,'a:0')
    v.ff('-i',candidate,'-map','0:v','-map','0:a','-f','null','-')
    v.ff('-i',candidate,'-t',5.8,'-map','0:v','-map','0:a','-c','copy','-movflags','+faststart',q/'opening-preview.mp4')
    (q/'verification.json').write_text(json.dumps(dict(reference='Base44, archived reference pane, original 25fps; positions tracked in screen space',replacement_frames=[119,242],unmodified_picture_frames=3555,identical_audio_packets=len(audio),continuous_frames=3679,full_decode=True),indent=2))
    candidate.rename(delivery)

if __name__=='__main__':main()
