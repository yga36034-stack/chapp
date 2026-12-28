import { registerRootComponent } from 'expo';
import App from './src/App';
import { checkUpdate } from './src/update';

void checkUpdate();

registerRootComponent(App);
