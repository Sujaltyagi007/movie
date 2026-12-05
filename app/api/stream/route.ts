export async function GET(): Promise<Response> {
  return new Response("Streaming is not available in this UI shell.", { status: 404 });
}
