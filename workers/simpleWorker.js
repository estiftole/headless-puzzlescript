const { parentPort } = require('worker_threads');
const { EnvWrapper } = require('../envs/singleEnv.js');

const GAME_TITLE = 'my_game';

class GameInstance {
  constructor(gameTitle) {
    this.gamePath = `./sources/${gameTitle}.ps`;
    this.env = new EnvWrapper(this.gamePath, false, 'real', null, 15, 15);
    this.stepSequence = [];
  }

  async start() {
    await this.env.start();
    await this.env.genericInit();
  }

  async hotswapGame(source) {
    await this.env.hotswapFromSource(source);
    await this.env.genericInit();
  }

  async getState() {
    const state = await this.env.getGameState()
    return {'current_state': state.grid_data.grid};
  }

  async getImage() {
    return await this.env.getImageArray();;
  }

  async step(action) {
    return await this.env.step(action);
  }

  async proceed() {
    const proceedingAllowed = await this.env.canProceed();
    return await this.env.proceed(proceedingAllowed);
  }

  async skipMessages() {
    return await this.env.skipMessages();
  }

  async perfromStepSequence(stepSequence = []) {
    for (let i = 0; i < stepSequence.length; i++) {
      const action = stepSequence[i];
      await this.env.step(action);
    }
    return 'Done';
  }

  async draw() {
    const { image, rows, cols } = await this.env.getStateImage();
    this.env.drawTerminalSprite(image, rows, cols);
  }

  async reset() {
    await this.env.reset();
  }

  close() {
    this.env.close();
  }
}

const workerSessions = new Map();

parentPort.on('message', async (message) => {
  if (message.type === 'start_session') {
    const game = new GameInstance(GAME_TITLE);
    await game.start();

    workerSessions.set(message.sessionId, game);
    parentPort.postMessage({
      sessionId: message.sessionId,
      type: message.type
    });
  }
  else {
    const game = workerSessions.get(message.sessionId);

    if (!game) {
      parentPort.postMessage({
        sessionId: message.sessionId,
        type: message.type,
        error: 'Session not found'
      });
      return;
    }

    try {
      if (message.type === 'step') {
        const result = await game.step(message.action);
        if (game.done) workerSessions.delete(message.sessionId);
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result
        });
      }
      else if (message.type === 'hotswap_game') {
        const result = await game.hotswapGame(message.source);
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result,
        });
      }
      else if (message.type === 'proceed') {
        const result = await game.proceed();
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result,
        });
      }
      else if (message.type === 'skip_messages') {
        const result = await game.skipMessages();
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result,
        });
      }
      else if (message.type === 'perform_step_sequence') {
        const result = await game.perfromStepSequence(message.step_sequence);
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result,
        });
      }
      else if (message.type === 'draw') {
        const result = await game.draw();
        if (game.done) workerSessions.delete(message.sessionId);
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result
        });
      }
      else if (message.type === 'get_state') {
        const result = await game.getState();
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type,
          ...result,
        });
      }
      else if (message.type === 'get_image') {
        const result = await game.getImage();
        parentPort.postMessage({
            sessionId: message.sessionId,
            type: message.type,
            shape: result.shape,
            rows: result.rows,
            cols: result.cols,
            image: result.image.buffer,
        }, [result.image.buffer]);
      }
      else if (message.type === 'reset') {
        await game.reset();
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type
        });
      }
      else if (message.type === 'close_session') {
        await game.close();
        workerSessions.delete(message.sessionId);
        parentPort.postMessage({
          sessionId: message.sessionId,
          type: message.type
        });
      }
    } catch (err) {
      parentPort.postMessage({ sessionId: message.sessionId, error: err.message });
    }
  }
});
