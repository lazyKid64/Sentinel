export default function LandingPage() {
  return (
    <main className="min-h-screen bg-ground text-ink font-sora">
      <div className="flex flex-col items-center justify-center min-h-screen">
        <h1 className="text-4xl font-space font-bold text-ink">Sentinel Landing Page</h1>
        <p className="mt-4 text-ink2">This is the isolated landing page route.</p>
        <div className="mt-8 flex gap-4">
          <div className="p-4 bg-ground2 border border-hairline rounded-md">
            <span className="text-healthy-lp font-plex">Healthy: 34D399</span>
          </div>
          <div className="p-4 bg-ground2 border border-hairline rounded-md">
            <span className="text-violet font-plex">Violet: 7C6FFF</span>
          </div>
        </div>
      </div>
    </main>
  );
}
