import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyMaterials} from '../tools/promo/studio/materials.mjs';
const root=resolve(process.env.PARITONE_PROMO_ASSETS || fileURLToPath(new URL('../tools/promo/studio',import.meta.url)));
await verifyMaterials(root,process.argv.includes('--conform'));
console.log('Verified promo materials:',root);
