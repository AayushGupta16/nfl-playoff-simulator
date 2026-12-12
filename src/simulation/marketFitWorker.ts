import { fitPlayoffMarkets } from './marketForecast';

self.onmessage = (event: MessageEvent<Parameters<typeof fitPlayoffMarkets>>) => {
    self.postMessage(fitPlayoffMarkets(...event.data));
};
