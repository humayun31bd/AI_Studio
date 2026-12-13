import { requireActor } from '@/lib/session';
import VoiceStudio from '@/components/VoiceStudio';

export default async function VoicePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireActor(locale);
  const bn = locale === 'bn';
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{bn ? 'AI ভয়েস স্টুডিও (ElevenLabs)' : 'AI Voice Studio (ElevenLabs)'}</h1>
      <VoiceStudio bn={bn} />
    </div>
  );
}
