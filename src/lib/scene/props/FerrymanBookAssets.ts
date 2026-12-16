/** 附件封面、校正书脊与用户全文摘录；全部是构建时静态资源。 */
export const FERRYMAN_BOOK_ASSETS = {
  1: {
    front: new URL('../../../assets/books/ferryman/cover-1.webp', import.meta.url).href,
    spine: new URL('../../../assets/books/ferryman/spine-1.webp', import.meta.url).href,
    pages: [
      new URL('../../../assets/books/ferryman/page-1-1.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-1-2.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-1-3.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-1-4.webp', import.meta.url).href,
    ],
  },
  2: {
    front: new URL('../../../assets/books/ferryman/cover-2.webp', import.meta.url).href,
    spine: new URL('../../../assets/books/ferryman/spine-2.webp', import.meta.url).href,
    pages: [
      new URL('../../../assets/books/ferryman/page-2-1.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-2-2.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-2-3.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-2-4.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-2-5.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-2-6.webp', import.meta.url).href,
    ],
  },
  3: {
    front: new URL('../../../assets/books/ferryman/cover-3.webp', import.meta.url).href,
    spine: new URL('../../../assets/books/ferryman/spine-3.webp', import.meta.url).href,
    pages: [
      new URL('../../../assets/books/ferryman/page-3-1.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-3-2.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-3-3.webp', import.meta.url).href,
      new URL('../../../assets/books/ferryman/page-3-4.webp', import.meta.url).href,
    ],
  },
} as const;
export const FERRYMAN_PAGE_EDGE = new URL('../../../assets/books/ferryman/page-edge.webp', import.meta.url).href;
