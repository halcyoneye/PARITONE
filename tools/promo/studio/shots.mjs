export const width = 1280, height = 720, fps = 25, frames = 1262;
export const shots = [
  [0, 'question', 'Opening punctuation and question'], [52, 'assemble', 'Application and code fragments'],
  [101, 'intro', 'Iridescent tile and opening title'], [145, 'prompt', 'Rental app prompt'],
  [179, 'store', 'Rental storefront materializes'], [234, 'tree', 'Source file tree'],
  [289, 'map', 'Route editor and moving blue point'], [317, 'trail', 'Blue point carries into mountain trail'],
  [348, 'connect', 'Calendar connection'], [391, 'events', 'Calendar blocks coalesce'],
  [415, 'calendar', 'Rental calendar and event'], [466, 'phone', 'Ride tracker and completion'],
  [535, 'rides', 'Ride history dashboard'], [559, 'github', 'Source control toolbar'],
  [579, 'terminal', 'Command prompt and syntax'], [673, 'drivetrain', 'Rear drivetrain macro'],
  [733, 'editor', 'Store editor and bike detail'], [792, 'order', 'Order completion establishes handlebar'],
  [823, 'pov', 'Match cut to same handlebar'], [835, 'scan', 'Iridescent scan crosses ride'],
  [889, 'grid', 'Inspection grid'], [942, 'fix', 'Issue panel and apply action'],
  [979, 'signals', 'Warning field converges'], [1042, 'publish', 'Publish and click'],
  [1089, 'profiles', 'Rider dashboard'], [1104, 'calendarRecap', 'Calendar recap'],
  [1113, 'mapRecap', 'Map recap'], [1124, 'launch', 'Published storefront'],
  [1146, 'reprise', 'Code fragments reprise'], [1158, 'outro', 'Title return'],
  [1201, 'tagline', 'Final tagline'],
].map(([inFrame, id, description], i, a) => ({inFrame, outFrame: a[i+1]?.[0] ?? frames, id, description}));

export function shotAt(frame) {
  const shot = shots.find(({inFrame, outFrame}) => inFrame <= frame && frame < outFrame);
  if (!shot || !Number.isInteger(frame)) throw new RangeError(`Invalid frame: ${frame}`);
  return shot;
}
