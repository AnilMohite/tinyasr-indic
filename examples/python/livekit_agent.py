"""A Hindi voice agent: tinyasr-indic listens on this machine, and LiveKit Cloud provides the LLM and the voice.

Usage: python livekit_agent.py console     talk to it in the terminal
       python livekit_agent.py dev         connect it to your LiveKit project
"""

from dotenv import load_dotenv
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, JobProcess, cli, inference

from tinyasr_indic.livekit import STT

LANGUAGE = "hi"
INSTRUCTIONS = """
You are a friendly voice assistant. Always answer in simple Hindi, in Devanagari script.
Keep each answer to one or two short sentences, without lists, symbols or emojis, because it is read aloud.
"""

load_dotenv(".env.local")


def load_models(process: JobProcess):
    """Runs before a call arrives, so that the caller does not wait for the model."""
    process.userdata["stt"] = STT(language=LANGUAGE)


server = AgentServer(setup_fnc=load_models)


@server.rtc_session()
async def answer_call(ctx: JobContext):
    session = AgentSession(
        stt=ctx.proc.userdata["stt"],
        vad=inference.VAD(),  # required: it tells the STT when the speaker has stopped
        llm=inference.LLM("google/gemma-4-31b-it"),
        tts=inference.TTS("cartesia/sonic-3.6", language=LANGUAGE),
    )
    await session.start(agent=Agent(instructions=INSTRUCTIONS), room=ctx.room)
    await session.generate_reply(instructions="Greet the user in Hindi and offer to help.")


if __name__ == "__main__":
    cli.run_app(server)
