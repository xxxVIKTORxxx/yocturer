export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const body = await request.json();
    const apiKey = env.GEMINI_API_KEY;

    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: { message: 'Переменная GEMINI_API_KEY не настроена в Cloudflare Pages' }
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const googleResponse = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: body.model || 'gemini-3.5-flash-lite',
          messages: body.messages,
          temperature: body.temperature ?? 0.5
        })
      }
    );

    const responseText = await googleResponse.text();
    return new Response(responseText, {
      status: googleResponse.status,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: { message: err.message } }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
