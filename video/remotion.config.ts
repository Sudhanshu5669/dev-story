import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(95);
Config.setCodec('h264');
Config.setCrf(16);
Config.setPixelFormat('yuv420p');
Config.setConcurrency(8);
// The background is a WebGL shader; ANGLE renders it on the GPU.
Config.setChromiumOpenGlRenderer('angle');
