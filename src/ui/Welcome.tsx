import { useNavigate } from '@tanstack/react-router';
import { connect, startDemo } from '~/lib/connection';
import { House } from './House';

/** The first start. Nothing on your network is contacted until you press the button. */
export function Welcome() {
  const go = useNavigate(), begin = async () => { await connect(); await go({ to: '/add', search: { first: true } as never }); };
  return (
    <>
      <div className="mx-auto grid w-full max-w-[1360px] flex-1 px-5 wide:grid-cols-2 wide:gap-22 wide:px-12">
        <div className="self-center py-10">
          <h1 className="text-balance text-[clamp(2.5rem,5vw,4rem)] leading-[1.02] tracking-[-0.035em]">Every light at home, on one screen</h1>
          <p className="mt-5 max-w-[34em] text-pretty text-lg text-muted">Control your WiZ, Philips Hue and Wipro/Tuya bulbs over your own <span className="whitespace-nowrap">Wi-Fi</span>. No account. No bulb cloud.</p>
          <div className="mt-8 flex flex-wrap gap-3"><button type="button" className="fill solid" onClick={() => void begin()}>Connect to my lights</button><button type="button" className="fill" onClick={() => void startDemo()}>Try the demo home</button></div>
          <p className="mt-5 max-w-[34em] text-muted">Use the same Wi-Fi or hotspot as your lights.</p>
        </div>
        <div className="mx-auto w-full max-w-[560px] self-end max-wide:max-w-[320px]"><House devices={[]} picture="lit" /></div>
      </div>
      <div aria-hidden="true" className="h-14 bg-earth" />
    </>
  );
}
