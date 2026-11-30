import {
  Chart,
  BarController,
  DoughnutController,
  LineController,
  ScatterController,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend
} from 'chart.js';

Chart.register(
  BarController,
  DoughnutController,
  LineController,
  ScatterController,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend
);

export { Chart };
