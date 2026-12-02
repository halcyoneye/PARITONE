from pathlib import Path
import json
import subprocess as sp

R = Path(__file__).resolve().parent
OUT = R/'out'
BASE = OUT/'PARITONE-Motion-29-QHD60-Tech-Commercial-Dynamic-Groove.mp4'
Q = OUT/'qa/motion30-wall-take1'
DEST = OUT/'PARITONE-Motion-30-QHD60-Tech-Commercial-Dynamic-Groove.mp4'

def ff(*args):
    sp.run(['ffmpeg','-hide_banner','-loglevel','error','-xerror','-n',*map(str,args)],check=True)

def packets(p,stream):
    return json.loads(sp.check_output(['ffprobe','-v','error','-select_streams',stream,'-show_packets','-show_data_hash','sha256','-show_entries','packet=pts,dts,duration,data_hash','-of','json',str(p)]))['packets']

def hashes(p):
    raw=sp.check_output(['ffmpeg','-v','error','-xerror','-i',str(p),'-map','0:v','-frames:v','251','-f','framehash','-hash','sha256','-']).decode()
    return [line.rsplit(',',1)[1].strip() for line in raw.splitlines() if not line.startswith('#')]

def main():
    assert not DEST.exists()
    prefix,middle,landing,tail=[Q/(s+'.mp4') for s in ('prefix','new-wall','return','tail')]
    options=['-an','-c:v','libx264','-bf','0','-pix_fmt','yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-video_track_timescale','60000']
    if not prefix.exists(): ff('-i',BASE,'-map','0:v:0','-frames:v','125','-c:v','copy',prefix)
    if not middle.exists(): ff('-framerate','60','-start_number','125','-i',Q/'f%04d.png','-frames:v','118','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709','-crf','11',*options,middle)
    # Retain the parent stream's High profile over the seven original logo frames.
    landing=Q/'return-high.mp4'
    if not landing.exists(): ff('-ss','4.05','-i',BASE,'-map','0:v:0','-frames:v','7','-qp','1','-profile:v','high',*options,landing)
    if not tail.exists(): ff('-ss','4.166667','-i',BASE,'-map','0:v:0','-c:v','copy',tail)
    order=Q/'master.ffconcat'
    order.write_text('ffconcat version 1.0\n'+''.join(f"file '{p.as_posix()}'\nduration {n/60:.9f}\n" for p,n in [(prefix,125),(middle,118),(landing,7),(tail,3429)]),encoding='ascii')
    candidate=Q/'candidate-high.mp4'
    ff('-f','concat','-safe','0','-i',order,'-i',BASE,'-map','0:v','-map','1:a','-c','copy','-bsf:v','setts=pts=N*1000:dts=N*1000:duration=1000','-video_track_timescale','60000','-movflags','+faststart',candidate)
    a,b=hashes(BASE),hashes(candidate)
    au=packets(candidate,'a:0'); assert au==packets(BASE,'a:0')
    vid=packets(candidate,'v:0'); old=packets(BASE,'v:0');assert len(vid)==len(old)==3679 and all((v['pts'],v['dts'],v['duration'])==(i*1000,i*1000,1000) for i,v in enumerate(vid))
    assert vid[251:]==old[251:] and len(a)==len(b)==251 and b[250]==a[250]
    diffs=[i for i,(x,y) in enumerate(zip(a,b)) if x!=y]; assert diffs and min(diffs)>=125 and max(diffs)<=249,diffs[:10]
    import re
    stats=sp.run(['ffmpeg','-hide_banner','-threads','4','-i',str(BASE),'-threads','4','-i',str(candidate),'-filter_complex','[0:v]trim=start_frame=243:end_frame=250,setpts=PTS-STARTPTS[a];[1:v]trim=start_frame=243:end_frame=250,setpts=PTS-STARTPTS[b];[a][b]ssim=stats_file=return-ssim.txt[v]','-map','[v]','-an','-f','null','-'],cwd=Q,check=True,capture_output=True)
    scores=[float(x) for x in re.findall(r'All:([\d.]+)',(Q/'return-ssim.txt').read_text())];assert len(scores)==7 and min(scores)>.997,scores
    ff('-i',candidate,'-map','0:v','-map','0:a','-f','null','-')
    ff('-i',candidate,'-t','5.8','-map','0:v','-map','0:a','-c','copy','-movflags','+faststart',Q/'opening-preview.mp4')
    (Q/'verification.json').write_text(json.dumps(dict(changed_range=[min(diffs),max(diffs)],changed_count=len(diffs),same_picture_outside=3679-len(diffs),return_ssim=scores,identical_audio_packets=len(au),total_frames=len(vid),full_decode=True),indent=2))
    candidate.rename(DEST)
    print(DEST,flush=True)

if __name__=='__main__':main()
