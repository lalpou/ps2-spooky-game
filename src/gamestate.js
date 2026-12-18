import { logScreenChange } from "./debuglog.js";

export class GameState {
  constructor(initState = 0) {
    this.state = initState;
  }

  getState() {
    return this.state;
  }

  setState(state) {
    logScreenChange(this.state, state);
    this.state = state;
  }
}
