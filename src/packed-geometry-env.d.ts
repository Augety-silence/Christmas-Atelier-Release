declare module 'virtual:packed-furniture' {
  const packs: { name: string; url: string; bytes: number; encodedBytes: number; sha256: string;
    segments: { offset: number; bytes: number; encodedOffset: number; encodedBytes: number;
      count: number; stride: number; mode: string }[] }[];
  export default packs;
}
