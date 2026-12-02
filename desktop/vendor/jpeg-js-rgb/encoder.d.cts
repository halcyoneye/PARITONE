declare function encode(image: {data: Uint8Array; width: number; height: number}, quality: number): {data: Buffer; width: number; height: number};
export = encode;
