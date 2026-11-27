import { Router } from 'express';
import { getWeather } from '../store/weather.ts';

export const weatherRouter = Router();

weatherRouter.get('/', (_req, res) => { res.json(getWeather()); });
