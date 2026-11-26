/** خطأ يحمل حالة HTTP مقصودة — يُترجم في apiError دون إفشاء تفاصيل داخلية. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
